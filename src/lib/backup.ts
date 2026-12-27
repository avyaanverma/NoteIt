import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  allFolders,
  allNotes,
  allTags,
  attachmentsFor,
  db,
  id,
  noteTags,
  type Attachment,
  type Folder,
  type Note,
  type Tag,
} from './database';
import { validateBackupShape } from './utils';

type BackupNote = Note & { tags: string[]; attachments: Attachment[] };
type BackupData = { folders: Folder[]; notes: BackupNote[]; tags: Tag[] };

export async function exportBackup() {
  const folders = allFolders();
  const notes = [...allNotes(), ...allNotes(undefined, true)];
  const tags = allTags();
  const payload = {
    manifest: { format: 'noteit-backup', version: 1, createdAt: new Date().toISOString() },
    folders,
    notes: notes.map((note) => ({
      ...note,
      tags: noteTags(note.id).map((tag) => tag.name),
      attachments: attachmentsFor(note.id),
    })),
    tags,
  };
  const file = new File(Paths.cache, `noteit-backup-${Date.now()}.json`);
  file.write(JSON.stringify(payload, null, 2));
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Export NoteIt backup' });
  }
  return file.uri;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateData(data: unknown): asserts data is BackupData {
  if (!isRecord(data) || !Array.isArray(data.folders) || !Array.isArray(data.notes) || !Array.isArray(data.tags)) {
    throw new Error('The backup is incomplete or malformed.');
  }
  for (const folder of data.folders) {
    if (!isRecord(folder) || typeof folder.id !== 'string' || typeof folder.name !== 'string' ||
      !(folder.parent_id === null || typeof folder.parent_id === 'string') ||
      !isFiniteNumber(folder.created_at) || !isFiniteNumber(folder.modified_at)) {
      throw new Error('The backup contains an invalid folder.');
    }
  }
  for (const tag of data.tags) {
    if (!isRecord(tag) || typeof tag.id !== 'string' || typeof tag.name !== 'string' || !isFiniteNumber(tag.created_at)) {
      throw new Error('The backup contains an invalid tag.');
    }
  }
  for (const note of data.notes) {
    if (!isRecord(note) || typeof note.id !== 'string' ||
      !(note.folder_id === null || typeof note.folder_id === 'string') ||
      typeof note.title !== 'string' || typeof note.content !== 'string' || typeof note.plain_text !== 'string' ||
      !isFiniteNumber(note.created_at) || !isFiniteNumber(note.modified_at) ||
      !(note.deleted_at === null || isFiniteNumber(note.deleted_at)) ||
      !(note.pinned === 0 || note.pinned === 1) ||
      !Array.isArray(note.tags) || !note.tags.every((tag) => typeof tag === 'string') ||
      !Array.isArray(note.attachments)) {
      throw new Error('The backup contains an invalid note.');
    }
    for (const attachment of note.attachments) {
      if (!isRecord(attachment) || typeof attachment.id !== 'string' ||
        typeof attachment.name !== 'string' || typeof attachment.uri !== 'string' ||
        typeof attachment.mime_type !== 'string' || !isFiniteNumber(attachment.size) ||
        !isFiniteNumber(attachment.created_at)) {
        throw new Error('The backup contains invalid attachment metadata.');
      }
    }
  }
}

export function validateBackup(text: string): BackupData {
  if (text.length > 100 * 1024 * 1024) throw new Error('The backup is too large.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }
  if (!validateBackupShape(value)) throw new Error('This is not a supported NoteIt backup.');
  const record = value as Record<string, unknown>;
  validateData(record);
  return record as unknown as BackupData;
}

export function importBackup(text: string, merge = true) {
  const data = validateBackup(text);
  db.withTransactionSync(() => {
    if (!merge) {
      db.execSync('DELETE FROM note_tags; DELETE FROM attachments; DELETE FROM notes; DELETE FROM folders; DELETE FROM tags;');
    }

    const folderIds = new Map<string, string>();
    const remainingFolders = [...data.folders];
    while (remainingFolders.length > 0) {
      const readyIndex = remainingFolders.findIndex((folder) =>
        folder.parent_id === null ||
        folderIds.has(folder.parent_id) ||
        db.getFirstSync<{ id: string }>('SELECT id FROM folders WHERE id=?', folder.parent_id) !== null,
      );
      if (readyIndex < 0) throw new Error('The backup contains a missing or circular folder parent.');
      const [folder] = remainingFolders.splice(readyIndex, 1);
      const existing = db.getFirstSync<{ id: string }>('SELECT id FROM folders WHERE id=?', folder.id);
      if (existing) {
        folderIds.set(folder.id, existing.id);
      } else {
        const parentId = folder.parent_id ? folderIds.get(folder.parent_id) ?? folder.parent_id : null;
        db.runSync(
          'INSERT INTO folders(id,name,parent_id,created_at,modified_at) VALUES (?,?,?,?,?)',
          folder.id, folder.name, parentId, folder.created_at, folder.modified_at,
        );
        folderIds.set(folder.id, folder.id);
      }
    }

    for (const tag of data.tags) {
      db.runSync('INSERT OR IGNORE INTO tags(id,name,created_at) VALUES (?,?,?)', tag.id, tag.name, tag.created_at);
    }

    for (const note of data.notes) {
      const collision = merge && db.getFirstSync<{ id: string }>('SELECT id FROM notes WHERE id=?', note.id);
      const noteId = collision ? id('note') : note.id;
      const folderId = note.folder_id ? folderIds.get(note.folder_id) ?? null : null;
      db.runSync(
        'INSERT INTO notes(id,folder_id,title,content,plain_text,created_at,modified_at,pinned,deleted_at) VALUES (?,?,?,?,?,?,?,?,?)',
        noteId, folderId, note.title, note.content, note.plain_text, note.created_at, note.modified_at, note.pinned, note.deleted_at,
      );

      for (const tagName of note.tags) {
        const tag = db.getFirstSync<Tag>('SELECT * FROM tags WHERE name=? COLLATE NOCASE', tagName);
        if (tag) db.runSync('INSERT OR IGNORE INTO note_tags(note_id,tag_id) VALUES (?,?)', noteId, tag.id);
      }

      for (const attachment of note.attachments) {
        const attachmentId = merge ? id('attachment') : attachment.id;
        db.runSync(
          'INSERT INTO attachments(id,note_id,name,uri,mime_type,size,created_at) VALUES (?,?,?,?,?,?,?)',
          attachmentId, noteId, attachment.name, attachment.uri, attachment.mime_type, attachment.size, attachment.created_at,
        );
      }
    }
  });
}
