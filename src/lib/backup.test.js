const { Buffer } = require('node:buffer');
jest.mock('expo-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');
  const sqlite = new DatabaseSync(':memory:');
  const adapter = {
    execSync: (sql) => sqlite.exec(sql),
    runSync: (sql, ...params) => sqlite.prepare(sql).run(...params),
    getAllSync: (sql, ...params) => sqlite.prepare(sql).all(...params),
    getFirstSync: (sql, ...params) => sqlite.prepare(sql).get(...params) ?? null,
    withTransactionSync: (task) => {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        task();
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { openDatabaseSync: () => adapter };
});

jest.mock('expo-file-system', () => require('./test-files'));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(),
}));

describe('backup validation and restore', () => {
  test('validates input before changes and merges without overwriting conflicting note IDs', () => {
    let database;
    let backup;
    jest.isolateModules(() => {
      database = require('./database');
      backup = require('./backup');
    });
    database.initializeDatabase();
    const original = database.createNote();
    database.saveNote(original.id, 'Local copy', '<p>local</p>', 'local');

    const document = {
      manifest: { format: 'noteit-backup', version: 1, createdAt: new Date().toISOString() },
      folders: [
        { id: 'backup-folder', name: 'Imported', parent_id: null, created_at: 1, modified_at: 1 },
      ],
      tags: [{ id: 'backup-tag', name: 'Project', created_at: 1 }],
      notes: [
        {
          id: original.id,
          folder_id: 'backup-folder',
          title: 'Imported copy',
          content: '<p>remote</p>',
          plain_text: 'remote',
          created_at: 1,
          modified_at: 1,
          pinned: 0,
          deleted_at: null,
          tags: ['Project'],
          attachments: [],
        },
      ],
    };

    expect(() => backup.importBackup('{broken json}')).toThrow(/valid JSON/);
    expect(database.getNote(original.id).title).toBe('Local copy');

    backup.importBackup(JSON.stringify(document), true);
    const notes = database.allNotes();
    expect(notes).toHaveLength(2);
    expect(database.getNote(original.id).title).toBe('Local copy');
    const imported = notes.find((note) => note.title === 'Imported copy');
    expect(imported.folder_id).toBe('backup-folder');
    expect(database.noteTags(imported.id).map((tag) => tag.name)).toEqual(['Project']);
  });
});

describe('portable backups', () => {
  const db = require('./database');
  const backup = require('./backup');
  const { File, files } = require('expo-file-system');
  const { storeAttachment, collectOrphans, removeFile } = require('./attachments');
  let original, archive;
  beforeEach(async () => {
    db.initializeDatabase();
    db.db.execSync('DELETE FROM notes;DELETE FROM tags;DELETE FROM imports;');
    files.clear();
    original = db.createNote();
    db.saveNote(original.id, 'Example', '<p>😀</p>', '😀');
    db.setNoteTags(original.id, ['test']);
    const source = new File('temporary');
    source.write(Buffer.alloc(300000, 255));
    await storeAttachment(original.id, { name: 'test.bin', uri: source.uri });
    source.delete();
    archive = new File(await backup.exportBackup());
  });
  test('detects same-size corruption in local files', async () => {
    const file = db.attachmentsFor(original.id)[0];
    files.get(file.uri)[0] = 0;
    await expect(backup.exportBackup()).rejects.toThrow(/damaged/);
  });
  test('rejects a second import while the first is staging', async () => {
    const first = backup.restoreFile(archive, true);
    await expect(backup.restoreFile(archive, false)).rejects.toThrow(/already in progress/);
    await first;
    expect(db.allNotes()).toHaveLength(2);
  });
  test('replacement preserves edits and new notes made while reading the archive', async () => {
    const restoring = backup.restoreFile(archive, false);
    db.saveNote(original.id, 'Edited', '<p>new</p>', 'new');
    const created = db.createNote();
    await expect(restoring).rejects.toThrow(/library changed/i);
    expect(db.getNote(original.id).title).toBe('Edited');
    expect(db.getNote(created.id)).toBeTruthy();
    expect(files.size).toBe(2);
    await backup.restoreFile(archive, false);
    expect(db.getNote(original.id).title).toBe('Example');
  });
  test('restores actual bytes and relationships after source loss', async () => {
    const previous = db.attachmentsFor(original.id)[0];
    new File(previous.uri).delete();
    await backup.restoreFile(archive, false);
    const restored = db.attachmentsFor(original.id)[0];
    expect(restored.uri).not.toEqual(previous.uri);
    expect(new File(restored.uri).size).toBe(300000);
    expect(db.noteTags(original.id)[0].name).toBe('test');
    expect(db.getNote(original.id).plain_text).toBe('😀');
  });
  test('merges a collision only once and cleans unused staged bytes', async () => {
    await backup.restoreFile(archive, true);
    await backup.restoreFile(archive, true);
    expect(db.allNotes()).toHaveLength(2);
    expect(files.size).toBe(3);
  });
  test.each([0, 48, -1])('rejects corruption at %i before replacement', async (offset) => {
    const bytes = files.get(archive.uri);
    bytes[offset < 0 ? bytes.length - 1 : offset] ^= 1;
    await expect(backup.restoreFile(archive, false)).rejects.toThrow();
    expect(db.getNote(original.id).title).toBe('Example');
    expect(files.size).toBe(2);
  });
  test('rolls back a failed insert and removes staged files', async () => {
    db.db.execSync(
      "CREATE TRIGGER reject_restore BEFORE INSERT ON attachments BEGIN SELECT RAISE(ABORT,'fault'); END",
    );
    try {
      await expect(backup.restoreFile(archive, false)).rejects.toThrow('fault');
      expect(db.getNote(original.id).title).toBe('Example');
      expect(files.size).toBe(2);
    } finally {
      db.db.execSync('DROP TRIGGER reject_restore');
    }
  });
  test('retains shared files and collects interrupted writes', () => {
    const copy = db.duplicateNote(original.id);
    const file = db.attachmentsFor(original.id)[0];
    db.removeAttachment(file.id);
    removeFile(file.uri);
    expect(new File(file.uri).exists).toBe(true);
    const orphan = new File('doc/attachments/managed-abc-def.pdf');
    orphan.write('partial');
    collectOrphans();
    expect(orphan.exists).toBe(false);
    db.softDeleteNote(copy.id);
    db.permanentDeleteNote(copy.id);
    collectOrphans();
    expect(new File(file.uri).exists).toBe(false);
  });
  test('copy failure leaves no unreferenced file or record', async () => {
    const source = new File('source');
    source.write('test');
    jest.spyOn(File.prototype, 'copy').mockImplementationOnce(async (file) => {
      file.write('partial');
      throw Error('disk full');
    });
    await expect(storeAttachment(original.id, { uri: source.uri, name: 'data.txt' })).rejects.toThrow(
      'disk full',
    );
    expect(files.size).toBe(3);
    expect(db.attachmentsFor(original.id)).toHaveLength(1);
  });
  test('rejects traversal names and malformed metadata', async () => {
    await expect(storeAttachment(original.id, { uri: archive.uri, name: '../bad' })).rejects.toThrow();
    expect(() =>
      backup.importBackup('{"manifest":{"format":"noteit-backup","version":99}}', false),
    ).toThrow();
    expect(db.getNote(original.id)).toBeTruthy();
  });
});

test('rejects incomplete legacy archive, cycles and missing relationships before mutation', () => {
  const { validateBackup } = require('./backup');
  const source = { manifest: { version: 1, format: 'noteit-backup' }, folders: [], notes: [], tags: [] };
  const folder = { id: 'a', name: 'A', parent_id: 'a', created_at: 1, modified_at: 1 };
  expect(() => validateBackup(JSON.stringify({ ...source, folders: [folder] }))).toThrow(/circular/);
  const note = {
    id: 'note',
    folder_id: 'a',
    title: 'title',
    content: '',
    plain_text: '',
    created_at: 1,
    modified_at: 1,
    pinned: 0,
    deleted_at: null,
    tags: [],
    attachments: [],
  };
  expect(() => validateBackup(JSON.stringify({ ...source, notes: [note] }))).toThrow(/relationship/);
  const file = {
    id: 'file',
    note_id: 'note',
    name: 'file.txt',
    uri: 'file:///data',
    mime_type: 'text/plain',
    created_at: 1,
    size: 10,
  };
  expect(() =>
    validateBackup(
      JSON.stringify({ ...source, notes: [{ ...note, folder_id: null, attachments: [file] }] }),
    ),
  ).toThrow(/Attachment/);
});
