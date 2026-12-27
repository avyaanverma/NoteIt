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

function loadDatabase() {
  let database;
  jest.isolateModules(() => {
    database = require('./database');
  });
  return database;
}

describe('SQLite repository integration', () => {
  test('initializes a fresh database before preference queries and remains idempotent', () => {
    const database = loadDatabase();
    expect(() => database.getPreference('theme', 'system')).toThrow(/has not been initialized/);

    database.initializeDatabase();
    expect(database.isDatabaseInitialized()).toBe(true);
    expect(database.getPreference('theme', 'system')).toBe('system');
    database.setPreference('theme', 'dark');

    database.initializeDatabase();
    expect(database.getPreference('theme', 'system')).toBe('dark');
    expect(database.db.getFirstSync('PRAGMA user_version').user_version).toBe(2);
  });

  test('adds missing columns to a partial existing schema without discarding its note', () => {
    const database = loadDatabase();
    database.db.execSync(`
      CREATE TABLE schema_meta (version INTEGER PRIMARY KEY);
      INSERT INTO schema_meta(version) VALUES (1);
      PRAGMA user_version = 1;
      CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT NOT NULL);
      INSERT INTO notes(id, title) VALUES ('legacy-note', 'Keep me');
    `);

    database.initializeDatabase();
    expect(database.getNote('legacy-note')).toMatchObject({
      id: 'legacy-note',
      title: 'Keep me',
      content: '',
      plain_text: '',
      pinned: 0,
      deleted_at: null,
    });
    expect(database.getPreference('theme', 'system')).toBe('system');
    expect(database.db.getFirstSync('PRAGMA user_version').user_version).toBe(2);
    expect(database.allFolders().some((folder) => folder.id === 'inbox')).toBe(true);
  });

  test('persists notes, folder changes, tags, search, deletion, and restoration', () => {
    const database = loadDatabase();
    database.initializeDatabase();

    database.createFolder('Journal');
    const folder = database.allFolders().find((item) => item.name === 'Journal');
    expect(folder).toBeTruthy();

    const note = database.createNote(folder.id);
    database.saveNote(note.id, 'Morning', '<p>coffee and plans</p>', 'coffee and plans');
    expect(database.getNote(note.id).plain_text).toBe('coffee and plans');
    expect(database.searchNotes('coffee').map((item) => item.id)).toContain(note.id);

    database.setNoteTags(note.id, ['#daily']);
    expect(database.noteTags(note.id).map((tag) => tag.name)).toEqual(['daily']);
    expect(database.notesByTag(database.noteTags(note.id)[0].id).map((item) => item.id)).toContain(note.id);

    database.softDeleteNote(note.id);
    expect(database.allNotes(undefined, true).map((item) => item.id)).toContain(note.id);
    database.restoreNote(note.id);
    expect(database.allNotes(folder.id).map((item) => item.id)).toContain(note.id);

    database.deleteFolder(folder.id);
    expect(database.getNote(note.id).folder_id).toBeNull();
  });

  test('runs application startup initialization before reading settings', () => {
    let database;
    let startup;
    jest.isolateModules(() => {
      startup = require('./startup');
      database = require('./database');
    });

    expect(startup.initializeApp()).toEqual({ theme: 'system', retentionDays: 30 });
    expect(database.getPreference('theme', 'system')).toBe('system');
  });
});
