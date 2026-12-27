import * as SQLite from 'expo-sqlite';

export type Folder = { id: string; name: string; parent_id: string | null; created_at: number; modified_at: number };
export type Note = { id: string; folder_id: string | null; title: string; content: string; plain_text: string; created_at: number; modified_at: number; pinned: number; deleted_at: number | null };
export type Tag = { id: string; name: string; created_at: number };
export type Attachment = { id: string; note_id: string; name: string; uri: string; mime_type: string; size: number; created_at: number };

const SCHEMA_VERSION = 2;
type Database = ReturnType<typeof SQLite.openDatabaseSync>;
let openedDatabase: Database | null = null;
let initialized = false;

function getDatabase(): Database {
  if (!openedDatabase) openedDatabase = SQLite.openDatabaseSync('noteit.db');
  return openedDatabase;
}

export const db = new Proxy({} as Database, {
  get(_target, property) {
    const database = getDatabase();
    const value = Reflect.get(database, property, database);
    return typeof value === 'function' ? value.bind(database) : value;
  },
});

const tableDefinitions = `
  CREATE TABLE IF NOT EXISTS schema_meta (version INTEGER PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, parent_id TEXT,
    created_at INTEGER NOT NULL, modified_at INTEGER NOT NULL,
    FOREIGN KEY(parent_id) REFERENCES folders(id) ON DELETE SET NULL
  );
  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY, folder_id TEXT, title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '', plain_text TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, modified_at INTEGER NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER,
    FOREIGN KEY(folder_id) REFERENCES folders(id) ON DELETE SET NULL
  );
  CREATE TABLE IF NOT EXISTS tags (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS note_tags (
    note_id TEXT NOT NULL, tag_id TEXT NOT NULL, PRIMARY KEY(note_id, tag_id),
    FOREIGN KEY(note_id) REFERENCES notes(id) ON DELETE CASCADE,
    FOREIGN KEY(tag_id) REFERENCES tags(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY, note_id TEXT NOT NULL, name TEXT NOT NULL, uri TEXT NOT NULL,
    mime_type TEXT NOT NULL, size INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
    FOREIGN KEY(note_id) REFERENCES notes(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS search_history (term TEXT PRIMARY KEY, searched_at INTEGER NOT NULL);
`;

const compatibilityColumns: Record<string, Record<string, string>> = {
  folders: { id: 'TEXT', name: "TEXT NOT NULL DEFAULT ''", parent_id: 'TEXT', created_at: 'INTEGER NOT NULL DEFAULT 0', modified_at: 'INTEGER NOT NULL DEFAULT 0' },
  notes: { id: 'TEXT', folder_id: 'TEXT', title: "TEXT NOT NULL DEFAULT ''", content: "TEXT NOT NULL DEFAULT ''", plain_text: "TEXT NOT NULL DEFAULT ''", created_at: 'INTEGER NOT NULL DEFAULT 0', modified_at: 'INTEGER NOT NULL DEFAULT 0', pinned: 'INTEGER NOT NULL DEFAULT 0', deleted_at: 'INTEGER' },
  tags: { id: 'TEXT', name: "TEXT NOT NULL DEFAULT ''", created_at: 'INTEGER NOT NULL DEFAULT 0' },
  note_tags: { note_id: "TEXT NOT NULL DEFAULT ''", tag_id: "TEXT NOT NULL DEFAULT ''" },
  attachments: { id: 'TEXT', note_id: "TEXT NOT NULL DEFAULT ''", name: "TEXT NOT NULL DEFAULT ''", uri: "TEXT NOT NULL DEFAULT ''", mime_type: "TEXT NOT NULL DEFAULT 'application/octet-stream'", size: 'INTEGER NOT NULL DEFAULT 0', created_at: 'INTEGER NOT NULL DEFAULT 0' },
  preferences: { key: "TEXT NOT NULL DEFAULT ''", value: "TEXT NOT NULL DEFAULT ''" },
  search_history: { term: "TEXT NOT NULL DEFAULT ''", searched_at: 'INTEGER NOT NULL DEFAULT 0' },
};

function assertInitialized() {
  if (!initialized) {
    throw new Error('NoteIt database has not been initialized. Complete startup initialization before using repositories.');
  }
}

function ensureColumns(table: string, columns: Record<string, string>) {
  const existing = new Set(db.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`).map((column) => column.name));
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.has(name)) {
      db.execSync(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }
}

function createDefaultFolder() {
  const now = Date.now();
  db.runSync(
    "INSERT OR IGNORE INTO folders(id,name,parent_id,created_at,modified_at) VALUES ('inbox','All Notes',NULL,?,?)",
    now,
    now,
  );
}

export function initializeDatabase() {
  if (initialized) return;

  try {
    db.execSync('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    const storedVersion = db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
    if (storedVersion > SCHEMA_VERSION) {
      throw new Error(`This database was created by a newer NoteIt version (${storedVersion}).`);
    }
    db.withTransactionSync(() => {
      db.execSync(tableDefinitions);
      for (const [table, columns] of Object.entries(compatibilityColumns)) {
        ensureColumns(table, columns);
      }
      db.execSync(`
        CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id, deleted_at, modified_at);
        CREATE INDEX IF NOT EXISTS idx_notes_deleted ON notes(deleted_at);
        INSERT OR IGNORE INTO schema_meta(version) VALUES (${SCHEMA_VERSION});
        PRAGMA user_version = ${SCHEMA_VERSION};
      `);
      createDefaultFolder();
    });
    initialized = true;
  } catch (error) {
    initialized = false;
    throw new Error('NoteIt could not initialize its local database. No existing data was reset.', { cause: error });
  }
}

export function isDatabaseInitialized() {
  return initialized;
}

export function id(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function allFolders(): Folder[] {
  assertInitialized();
  return db.getAllSync<Folder>('SELECT * FROM folders ORDER BY name COLLATE NOCASE');
}

export function createFolder(name: string, parentId: string | null = null) {
  assertInitialized();
  const now = Date.now();
  db.runSync('INSERT INTO folders(id,name,parent_id,created_at,modified_at) VALUES (?,?,?,?,?)', id('folder'), name.trim(), parentId, now, now);
}

export function renameFolder(folderId: string, name: string) {
  assertInitialized();
  db.runSync('UPDATE folders SET name=?,modified_at=? WHERE id=?', name.trim(), Date.now(), folderId);
}

export function deleteFolder(folderId: string) {
  assertInitialized();
  db.withTransactionSync(() => {
    db.runSync('UPDATE notes SET folder_id=NULL WHERE folder_id=?', folderId);
    db.runSync('DELETE FROM folders WHERE id=?', folderId);
  });
}

export function allNotes(folderId?: string, includeDeleted = false): Note[] {
  assertInitialized();
  if (includeDeleted) return db.getAllSync<Note>('SELECT * FROM notes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC');
  if (folderId) return db.getAllSync<Note>('SELECT * FROM notes WHERE folder_id=? AND deleted_at IS NULL ORDER BY pinned DESC,modified_at DESC', folderId);
  return db.getAllSync<Note>('SELECT * FROM notes WHERE deleted_at IS NULL ORDER BY pinned DESC,modified_at DESC');
}

export function getNote(noteId: string): Note | null {
  assertInitialized();
  return db.getFirstSync<Note>('SELECT * FROM notes WHERE id=?', noteId) ?? null;
}

export function createNote(folderId: string | null = null): Note {
  assertInitialized();
  const now = Date.now();
  const noteId = id('note');
  db.runSync('INSERT INTO notes(id,folder_id,title,content,plain_text,created_at,modified_at,pinned,deleted_at) VALUES (?,?,?,?,?,?,?,?,NULL)', noteId, folderId, '', '', '', now, now, 0);
  const note = getNote(noteId);
  if (!note) throw new Error('The new note could not be read after it was created.');
  return note;
}

export function saveNote(noteId: string, title: string, content: string, plainText: string) {
  assertInitialized();
  db.runSync('UPDATE notes SET title=?,content=?,plain_text=?,modified_at=? WHERE id=?', title, content, plainText, Date.now(), noteId);
}

export function setNotePinned(noteId: string, pinned: boolean) {
  assertInitialized();
  db.runSync('UPDATE notes SET pinned=?,modified_at=? WHERE id=?', pinned ? 1 : 0, Date.now(), noteId);
}

export function moveNote(noteId: string, folderId: string | null) {
  assertInitialized();
  db.runSync('UPDATE notes SET folder_id=?,modified_at=? WHERE id=?', folderId, Date.now(), noteId);
}

export function duplicateNote(noteId: string): Note | null {
  assertInitialized();
  const note = getNote(noteId);
  if (!note) return null;
  const now = Date.now();
  const copyId = id('note');
  db.runSync('INSERT INTO notes(id,folder_id,title,content,plain_text,created_at,modified_at,pinned,deleted_at) VALUES (?,?,?,?,?,?,?,?,NULL)', copyId, note.folder_id, `${note.title || 'Untitled'} Copy`, note.content, note.plain_text, now, now, 0);
  return getNote(copyId);
}

export function softDeleteNote(noteId: string) {
  assertInitialized();
  db.runSync('UPDATE notes SET deleted_at=? WHERE id=?', Date.now(), noteId);
}

export function restoreNote(noteId: string) {
  assertInitialized();
  db.runSync('UPDATE notes SET deleted_at=NULL,modified_at=? WHERE id=?', Date.now(), noteId);
}

export function permanentDeleteNote(noteId: string) {
  assertInitialized();
  db.runSync('DELETE FROM notes WHERE id=?', noteId);
}

export function cleanupDeleted(retentionDays: number) {
  assertInitialized();
  db.runSync('DELETE FROM notes WHERE deleted_at IS NOT NULL AND deleted_at < ?', Date.now() - retentionDays * 86400000);
}

export function allTags(): Tag[] {
  assertInitialized();
  return db.getAllSync<Tag>('SELECT * FROM tags ORDER BY name COLLATE NOCASE');
}

export function createTag(name: string) {
  assertInitialized();
  const clean = name.trim().replace(/^#/, '');
  if (clean) db.runSync('INSERT OR IGNORE INTO tags(id,name,created_at) VALUES (?,?,?)', id('tag'), clean, Date.now());
}

export function renameTag(tagId: string, name: string) {
  assertInitialized();
  db.runSync('UPDATE tags SET name=? WHERE id=?', name.trim().replace(/^#/, ''), tagId);
}

export function deleteTag(tagId: string) {
  assertInitialized();
  db.runSync('DELETE FROM tags WHERE id=?', tagId);
}

export function setNoteTags(noteId: string, tagNames: string[]) {
  assertInitialized();
  db.withTransactionSync(() => {
    db.runSync('DELETE FROM note_tags WHERE note_id=?', noteId);
    for (const name of tagNames) {
      const clean = name.trim().replace(/^#/, '');
      if (!clean) continue;
      db.runSync('INSERT OR IGNORE INTO tags(id,name,created_at) VALUES (?,?,?)', id('tag'), clean, Date.now());
      const tag = db.getFirstSync<Tag>('SELECT * FROM tags WHERE name=? COLLATE NOCASE', clean);
      if (tag) db.runSync('INSERT OR IGNORE INTO note_tags(note_id,tag_id) VALUES (?,?)', noteId, tag.id);
    }
  });
}

export function noteTags(noteId: string): Tag[] {
  assertInitialized();
  return db.getAllSync<Tag>('SELECT t.* FROM tags t JOIN note_tags nt ON nt.tag_id=t.id WHERE nt.note_id=? ORDER BY t.name', noteId);
}

export function notesByTag(tagId: string): Note[] {
  assertInitialized();
  return db.getAllSync<Note>('SELECT n.* FROM notes n JOIN note_tags nt ON nt.note_id=n.id WHERE nt.tag_id=? AND n.deleted_at IS NULL ORDER BY n.modified_at DESC', tagId);
}

export function searchNotes(term: string): Note[] {
  assertInitialized();
  const trimmed = term.trim();
  if (!trimmed) return allNotes();
  const query = `%${trimmed.replace(/[%_]/g, (match) => `\\${match}`)}%`;
  db.runSync('INSERT OR REPLACE INTO search_history(term,searched_at) VALUES (?,?)', trimmed, Date.now());
  return db.getAllSync<Note>(
    `SELECT DISTINCT n.* FROM notes n
      LEFT JOIN folders f ON f.id=n.folder_id
      LEFT JOIN note_tags nt ON nt.note_id=n.id
      LEFT JOIN tags t ON t.id=nt.tag_id
      LEFT JOIN attachments a ON a.note_id=n.id
      WHERE n.deleted_at IS NULL AND (
        n.title LIKE ? ESCAPE '\\' OR n.plain_text LIKE ? ESCAPE '\\' OR
        f.name LIKE ? ESCAPE '\\' OR t.name LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\'
      )
      ORDER BY n.pinned DESC,n.modified_at DESC`,
    query, query, query, query, query,
  );
}

export function searchHistory(limit = 10): string[] {
  assertInitialized();
  return db.getAllSync<{ term: string }>('SELECT term FROM search_history ORDER BY searched_at DESC LIMIT ?', limit).map((row) => row.term);
}

export function clearSearchHistory() {
  assertInitialized();
  db.runSync('DELETE FROM search_history');
}

export function attachmentsFor(noteId: string): Attachment[] {
  assertInitialized();
  return db.getAllSync<Attachment>('SELECT * FROM attachments WHERE note_id=? ORDER BY created_at DESC', noteId);
}

export function addAttachment(noteId: string, name: string, uri: string, mimeType: string, size: number) {
  assertInitialized();
  db.runSync('INSERT INTO attachments(id,note_id,name,uri,mime_type,size,created_at) VALUES (?,?,?,?,?,?,?)', id('attach'), noteId, name, uri, mimeType, size, Date.now());
}

export function removeAttachment(attachmentId: string) {
  assertInitialized();
  db.runSync('DELETE FROM attachments WHERE id=?', attachmentId);
}

export function getPreference(key: string, fallback = ''): string {
  assertInitialized();
  return db.getFirstSync<{ value: string }>('SELECT value FROM preferences WHERE key=?', key)?.value ?? fallback;
}

export function setPreference(key: string, value: string) {
  assertInitialized();
  db.runSync('INSERT OR REPLACE INTO preferences(key,value) VALUES (?,?)', key, value);
}
