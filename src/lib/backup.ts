import { File, Paths, FileMode, type FileHandle } from 'expo-file-system';
import { destination, validateFile, finishStaging } from './attachments';
import * as Sharing from 'expo-sharing';
import {
  allFolders,
  getPreference,
  allTags,
  db,
  id,
  type Attachment,
  type Folder,
  type Note,
  type Tag,
} from './database';
import { validateBackupShape } from './utils';

type BackupNote = Note & { tags: string[]; attachments: (Attachment & { hash?: string })[] };
type BackupData = {
  folders: Folder[];
  notes: BackupNote[];
  tags: Tag[];
  preferences?: { theme: string; sort: string };
  manifest: { version: number };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000
  );
}

function validateData(data: unknown): asserts data is BackupData {
  if (
    !isRecord(data) ||
    !Array.isArray(data.folders) ||
    !Array.isArray(data.notes) ||
    !Array.isArray(data.tags)
  ) {
    throw new Error('The backup is incomplete or malformed.');
  }
  for (const folder of data.folders) {
    if (
      !isRecord(folder) ||
      typeof folder.id !== 'string' ||
      typeof folder.name !== 'string' ||
      !(folder.parent_id === null || typeof folder.parent_id === 'string') ||
      !isTimestamp(folder.created_at) ||
      !isTimestamp(folder.modified_at)
    ) {
      throw new Error('The backup contains an invalid folder.');
    }
  }
  for (const tag of data.tags) {
    if (
      !isRecord(tag) ||
      typeof tag.id !== 'string' ||
      typeof tag.name !== 'string' ||
      !isTimestamp(tag.created_at)
    ) {
      throw new Error('The backup contains an invalid tag.');
    }
  }
  for (const note of data.notes) {
    if (
      !isRecord(note) ||
      typeof note.id !== 'string' ||
      !(note.folder_id === null || typeof note.folder_id === 'string') ||
      typeof note.title !== 'string' ||
      typeof note.content !== 'string' ||
      typeof note.plain_text !== 'string' ||
      !isTimestamp(note.created_at) ||
      !isTimestamp(note.modified_at) ||
      !(note.deleted_at === null || isTimestamp(note.deleted_at)) ||
      !(note.pinned === 0 || note.pinned === 1) ||
      !Array.isArray(note.tags) ||
      !note.tags.every((tag) => typeof tag === 'string') ||
      !Array.isArray(note.attachments)
    ) {
      throw new Error('The backup contains an invalid note.');
    }
    for (const attachment of note.attachments) {
      if (
        !isRecord(attachment) ||
        typeof attachment.id !== 'string' ||
        typeof attachment.name !== 'string' ||
        typeof attachment.uri !== 'string' ||
        typeof attachment.mime_type !== 'string' ||
        !isTimestamp(attachment.size) ||
        !isTimestamp(attachment.created_at)
      ) {
        throw new Error('The backup contains invalid attachment metadata.');
      }
    }
  }
}

export function validateBackup(text: string): BackupData {
  if (text.length > manifestLimit) throw new Error('The backup is too large.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }
  if (!validateBackupShape(value)) throw new Error('This is not a supported NoteIt backup.');
  const record = value as Record<string, unknown>;
  validateData(record);
  const data = record as unknown as BackupData;
  const unique = (items: { id: string }[]) => {
    const ids = new Set(items.map((item) => item.id));
    if (
      ids.size !== items.length ||
      items.length > 100000 ||
      [...ids].some((id) => !id.trim() || id.length > 200 || id.includes('\0'))
    )
      throw new Error('Invalid or duplicate identifiers.');
    return ids;
  };
  const folders = unique(data.folders);
  const tags = new Set(data.tags.map((tag) => tag.name));
  unique(data.tags);
  unique(data.notes);
  unique(data.notes.flatMap((note) => note.attachments));
  if (tags.size !== data.tags.length || data.tags.some((t) => !t.name.trim() || t.name.length > 120))
    throw new Error('Invalid tags.');
  const parents = new Map(data.folders.map((f) => [f.id, f.parent_id]));
  const visited = new Set<string>();
  for (const folder of data.folders) {
    if (
      !folder.name.trim() ||
      folder.name.length > 120 ||
      (folder.id === 'inbox' && folder.parent_id !== null)
    )
      throw new Error('Invalid folder.');
    const path = new Set<string>();
    let current: string | null = folder.id;
    while (current !== null && !visited.has(current)) {
      if (path.has(current) || !folders.has(current))
        throw new Error('Missing or circular folder parent.');
      path.add(current);
      current = parents.get(current) ?? null;
    }
    path.forEach((id) => visited.add(id));
  }
  const portable = data.manifest.version === 2;
  for (const note of data.notes) {
    if (new Set(note.tags).size !== note.tags.length) throw new Error('Duplicate tag relationship.');
    if (
      (note.folder_id !== null && !folders.has(note.folder_id)) ||
      note.tags.some((name) => !tags.has(name))
    )
      throw new Error('Missing relationship.');
    for (const file of note.attachments) {
      if (
        !portable ||
        file.note_id !== note.id ||
        file.uri !== '' ||
        !/^[a-f0-9]{32}$/i.test(file.hash ?? '')
      )
        throw new Error('Attachment contents unavailable or invalid.');
      validateFile(file.name, file.mime_type, file.size);
    }
  }
  if (
    portable &&
    (!isRecord(data.preferences) ||
      !['light', 'dark', 'system'].includes(data.preferences.theme) ||
      !['title', 'created', 'modified'].includes(data.preferences.sort))
  )
    throw new Error('Invalid preferences.');
  return data;
}

let restoring = false;

function libraryVersion() {
  // SQLite tracks this connection's writes separately from other connections' commits.
  const { changes } = db.getFirstSync<{ changes: number }>('SELECT total_changes() AS changes')!;
  const { data_version } = db.getFirstSync<{ data_version: number }>('PRAGMA data_version')!;
  return changes + ':' + data_version;
}

export function importBackup(text: string, merge = true) {
  if (restoring) throw new Error('An import is already in progress.');
  const data = validateBackup(text);
  if (data.manifest.version !== 1 || data.notes.some((note) => note.attachments.length))
    throw new Error('Select the complete archive.');
  restore(data, merge, 'legacy:' + text);
}

function restore(data: BackupData, merge: boolean, signature: string, expectedVersion?: string) {
  db.withTransactionSync(() => {
    if (merge && db.getFirstSync('SELECT signature FROM imports WHERE signature=?', signature)) return;
    if (!merge) {
      if (expectedVersion !== undefined && libraryVersion() !== expectedVersion)
        throw new Error('The library changed during import. Review your notes before replacing them.');
      db.execSync('DELETE FROM imports');
      if (data.preferences) {
        for (const key of ['theme', 'sort'] as const)
          db.runSync('INSERT OR REPLACE INTO preferences VALUES (?,?)', key, data.preferences[key]);
      }
      db.execSync(
        'DELETE FROM note_tags; DELETE FROM attachments; DELETE FROM notes; DELETE FROM folders; DELETE FROM tags;',
      );
    }

    const now = Date.now();
    db.runSync("INSERT OR IGNORE INTO folders VALUES ('inbox','All Notes',NULL,?,?)", now, now);
    const folderIds = new Map<string, string>();
    const children = new Map<string | null, Folder[]>();
    for (const folder of data.folders) {
      if (!children.has(folder.parent_id)) children.set(folder.parent_id, []);
      children.get(folder.parent_id)!.push(folder);
    }
    const queue = [...(children.get(null) ?? [])];
    for (const folder of queue) {
      for (const child of children.get(folder.id) ?? []) queue.push(child);
      const existing = db.getFirstSync<{ id: string }>('SELECT id FROM folders WHERE id=?', folder.id);
      if (existing && folder.id === 'inbox') {
        folderIds.set(folder.id, existing.id);
      } else {
        const target = existing ? id('folder') : folder.id;
        const parentId = folder.parent_id ? folderIds.get(folder.parent_id)! : null;
        db.runSync(
          'INSERT INTO folders(id,name,parent_id,created_at,modified_at) VALUES (?,?,?,?,?)',
          target,
          folder.name,
          parentId,
          folder.created_at,
          folder.modified_at,
        );
        folderIds.set(folder.id, target);
      }
    }

    for (const tag of data.tags) {
      db.runSync(
        'INSERT OR IGNORE INTO tags(id,name,created_at) VALUES (?,?,?)',
        db.getFirstSync('SELECT id FROM tags WHERE id=?', tag.id) ? id('tag') : tag.id,
        tag.name,
        tag.created_at,
      );
    }

    for (const note of data.notes) {
      const collision =
        merge && db.getFirstSync<{ id: string }>('SELECT id FROM notes WHERE id=?', note.id);
      const noteId = collision ? id('note') : note.id;
      const folderId = note.folder_id ? (folderIds.get(note.folder_id) ?? null) : null;
      db.runSync(
        'INSERT INTO notes(id,folder_id,title,content,plain_text,created_at,modified_at,pinned,deleted_at) VALUES (?,?,?,?,?,?,?,?,?)',
        noteId,
        folderId,
        note.title,
        note.content,
        note.plain_text,
        note.created_at,
        note.modified_at,
        note.pinned,
        note.deleted_at,
      );

      for (const tagName of note.tags) {
        const tag = db.getFirstSync<Tag>('SELECT * FROM tags WHERE name=?', tagName);
        if (tag)
          db.runSync('INSERT OR IGNORE INTO note_tags(note_id,tag_id) VALUES (?,?)', noteId, tag.id);
      }

      for (const attachment of note.attachments) {
        const attachmentId = merge ? id('attachment') : attachment.id;
        db.runSync(
          'INSERT INTO attachments(id,note_id,name,uri,mime_type,size,created_at,digest) VALUES (?,?,?,?,?,?,?,?)',
          attachmentId,
          noteId,
          attachment.name,
          attachment.uri,
          attachment.mime_type,
          attachment.size,
          attachment.created_at,
          attachment.hash ?? null,
        );
      }
    }
    db.runSync('INSERT INTO imports VALUES (?)', signature);
  });
}

const limit = 512 * 1024 * 1024;
const manifestLimit = 16 * 1024 * 1024;
const magic = 'NOTEIT02';
const headerLength = 48;
async function transfer(source: FileHandle, target: FileHandle, length: number) {
  while (length > 0) {
    const chunk = await source.readBytes(Math.min(length, 256 * 1024));
    if (!chunk.length) throw new Error('Truncated archive.');
    await target.writeBytes(chunk);
    length -= chunk.length;
  }
}

async function copyPart(source: FileHandle, target: File, length: number) {
  target.create();
  const output = target.open();
  try {
    await transfer(source, output, length);
  } finally {
    output.close();
  }
}

async function snapshot() {
  const notes = db.getAllSync<Note>('SELECT * FROM notes ORDER BY id').map((note) => ({
    ...note,
    tags: [] as string[],
    attachments: [] as BackupNote['attachments'],
  }));
  const byId = new Map(notes.map((note) => [note.id, note]));
  for (const row of db.getAllSync<{ note_id: string; name: string }>(
    'SELECT note_id,name FROM note_tags JOIN tags ON id=tag_id ORDER BY name',
  )) {
    byId.get(row.note_id)!.tags.push(row.name);
  }
  const sources = new Map<string, File>();
  const entries = db.getAllSync<Attachment>('SELECT * FROM attachments ORDER BY id');
  const preferences = {
    theme: getPreference('theme', 'system'),
    sort: getPreference('sort', 'modified'),
  };
  const folders = allFolders();
  const tags = allTags();
  for (const entry of entries) {
    const file = new File(entry.uri);
    validateFile(entry.name, entry.mime_type, entry.size);
    const hash = await file.digest('MD5');
    if (!hash || file.size !== entry.size || (entry.digest && hash !== entry.digest))
      throw new Error('Missing or damaged attachment: ' + entry.name);
    sources.set(entry.id, file);
    byId.get(entry.note_id)!.attachments.push({ ...entry, uri: '', hash });
  }
  const data = {
    manifest: { format: 'noteit-backup', version: 2 },
    folders,
    notes,
    tags,
    preferences,
  };
  return { data, sources };
}

export async function exportBackup() {
  const { data, sources } = await snapshot();
  const manifest = new File(Paths.cache, id('manifest'));
  const archive = new File(Paths.cache, id('backup') + '.noteit');
  try {
    const json = JSON.stringify(data);
    validateBackup(json);
    manifest.write(json);
    const size = manifest.size;
    const total = headerLength + size + [...sources.values()].reduce((sum, file) => sum + file.size, 0);
    const digest = await manifest.digest('MD5');
    if (!digest || size > manifestLimit || total > limit)
      throw new Error('Backup too large or unreadable.');
    const header = magic + size.toString(16).padStart(8, '0') + digest;
    archive.create();
    const output = archive.open();
    try {
      await output.writeBytes(Uint8Array.from(header, (char) => char.charCodeAt(0)));
      for (const file of [
        manifest,
        ...data.notes.flatMap((note) => note.attachments.map((a) => sources.get(a.id)!)),
      ]) {
        const input = file.open(FileMode.ReadOnly);
        try {
          await transfer(input, output, file.size);
        } finally {
          input.close();
        }
      }
    } finally {
      output.close();
    }
    if (archive.size !== total) throw new Error('Incomplete archive.');
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable.');
    await Sharing.shareAsync(archive.uri, {
      mimeType: 'application/octet-stream',
      dialogTitle: 'Export NoteIt backup',
    });
    return archive.uri;
  } catch (error) {
    if (archive.exists) archive.delete();
    throw error;
  } finally {
    if (manifest.exists) manifest.delete();
  }
}

export async function restoreFile(file: File, merge: boolean) {
  if (restoring) throw new Error('An import is already in progress.');
  restoring = true;
  try {
    await restoreArchive(file, merge, merge ? undefined : libraryVersion());
  } finally {
    restoring = false;
  }
}

async function restoreArchive(file: File, merge: boolean, expectedVersion?: string) {
  if (!file.size || file.size > limit) throw new Error('Invalid archive size.');
  const input = file.open(FileMode.ReadOnly);
  const manifest = new File(Paths.cache, id('manifest'));
  const staged: File[] = [];
  let committed = false;
  try {
    const header = String.fromCharCode(...(await input.readBytes(headerLength)));
    if (!header.startsWith(magic)) {
      if (file.size > manifestLimit) throw new Error('Invalid legacy backup.');
      const text = await file.text();
      const data = validateBackup(text);
      if (data.manifest.version !== 1 || data.notes.some((n) => n.attachments.length))
        throw new Error('Missing attachment contents.');
      restore(data, merge, 'legacy:' + (await file.digest('MD5')), expectedVersion);
      return;
    }
    if (!/^NOTEIT02[a-f0-9]{40}$/i.test(header)) throw new Error('Invalid header.');
    const length = parseInt(header.slice(8, 16), 16);
    const signature = header.slice(16);
    if (!length || length > manifestLimit || length + headerLength > file.size)
      throw new Error('Invalid manifest length.');
    await copyPart(input, manifest, length);
    if ((await manifest.digest('MD5')) !== signature) throw new Error('Damaged manifest.');
    const data = validateBackup(await manifest.text());
    if (data.manifest.version !== 2) throw new Error('Invalid archive version.');
    const entries = data.notes.flatMap((note) => note.attachments);
    if (entries.reduce((sum, entry) => sum + entry.size, headerLength + length) !== file.size)
      throw new Error('Invalid archive length.');
    for (const entry of entries) {
      const target = destination(entry.name);
      staged.push(target);
      await copyPart(input, target, entry.size);
      if ((await target.digest('MD5')) !== entry.hash || target.size !== entry.size)
        throw new Error('Damaged attachment.');
      entry.uri = target.uri;
    }
    restore(data, merge, signature, expectedVersion);
    committed = true;
  } finally {
    input.close();
    if (manifest.exists) manifest.delete();
    for (const file of staged) {
      finishStaging(file);
      if (
        file.exists &&
        (!committed || !db.getFirstSync('SELECT id FROM attachments WHERE uri=?', file.uri))
      )
        file.delete();
    }
  }
}
