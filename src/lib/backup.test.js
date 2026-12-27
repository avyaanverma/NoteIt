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

jest.mock('expo-file-system', () => ({ File: class {}, Paths: { cache: '' } }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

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
      folders: [{ id: 'backup-folder', name: 'Imported', parent_id: null, created_at: 1, modified_at: 1 }],
      tags: [{ id: 'backup-tag', name: 'Project', created_at: 1 }],
      notes: [{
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
      }],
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
