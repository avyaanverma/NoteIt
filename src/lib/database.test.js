jest.mock('expo-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');
  return {
    openDatabaseSync: () => {
      const sqlite = new DatabaseSync(':memory:');
      const adapter = {
        execSync: (sql) => sqlite.exec(sql),
        runSync: (sql, ...params) => sqlite.prepare(sql).run(...params),
        getAllAsync: async (sql, ...params) => sqlite.prepare(sql).all(...params),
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
      return adapter;
    },
  };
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
    expect(database.db.getFirstSync('PRAGMA user_version').user_version).toBe(3);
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
    expect(database.db.getFirstSync('PRAGMA user_version').user_version).toBe(3);
    expect(database.allFolders().some((folder) => folder.id === 'inbox')).toBe(true);
  });

  test('failed permanent draft deletion rolls back the soft delete', () => {
    const database = loadDatabase();
    database.initializeDatabase();
    const note = database.createNote();
    database.db.execSync(
      "CREATE TRIGGER reject_delete BEFORE DELETE ON notes BEGIN SELECT RAISE(ABORT,'fault'); END",
    );
    expect(() => database.discardEmptyDraft(note.id)).toThrow('fault');
    expect(database.getNote(note.id)).toEqual(note);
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
    expect(database.notesByTag(database.noteTags(note.id)[0].id).map((item) => item.id)).toContain(
      note.id,
    );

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

describe('relationships and previews', () => {
  const database = require('./database');
  const { previews, folderCounts, tagCounts } = require('./previews');
  beforeEach(() => {
    database.initializeDatabase();
    database.db.execSync("DELETE FROM notes;DELETE FROM tags;DELETE FROM folders WHERE id!='inbox'");
  });
  test('prevents cycles and promotes children on deletion', () => {
    database.createFolder('Parent');
    const parent = database.allFolders().find((f) => f.name === 'Parent');
    database.createFolder('Child', parent.id);
    const child = database.allFolders().find((f) => f.name === 'Child');
    expect(() => database.moveFolder(parent.id, child.id)).toThrow();
    database.deleteFolder(parent.id);
    expect(database.allFolders().find((f) => f.id === child.id).parent_id).toBeNull();
  });
  test('keeps active notes safe from permanent deletion and retention', () => {
    const note = database.createNote();
    database.permanentDeleteNote(note.id);
    database.cleanupDeleted(30);
    expect(database.getNote(note.id)).toBeTruthy();
    database.softDeleteNote(note.id);
    expect(() => database.saveNote(note.id, 'late', '', '')).toThrow();
    database.db.runSync('UPDATE notes SET deleted_at=1 WHERE id=?', note.id);
    database.cleanupDeleted(30);
    expect(database.getNote(note.id)).toBeNull();
  });
  test('rolls back duplication on a child constraint error', () => {
    const note = database.createNote();
    database.setNoteTags(note.id, ['tag']);
    database.db.execSync(
      "CREATE TRIGGER fail_copy BEFORE INSERT ON note_tags BEGIN SELECT RAISE(ABORT,'failure'); END",
    );
    try {
      expect(() => database.duplicateNote(note.id)).toThrow();
      expect(database.allNotes()).toHaveLength(1);
    } finally {
      database.db.execSync('DROP TRIGGER fail_copy');
    }
  });
  test('deduplicates and removes relationships and counts active notes', () => {
    const note = database.createNote('inbox');
    database.setNoteTags(note.id, ['tag', 'tag']);
    expect(tagCounts()[0].count).toBe(1);
    expect(folderCounts().active).toBe(1);
    database.setNoteTags(note.id, []);
    expect(tagCounts()[0].count).toBe(0);
    database.softDeleteNote(note.id);
    expect(folderCounts().deleted).toBe(1);
  });
  test('searches literal wildcards, scopes by tag and returns a bounded preview', async () => {
    const note = database.createNote();
    database.saveNote(note.id, 'A', '<b>body</b>', 'x'.repeat(300) + '%_\\');
    database.setNoteTags(note.id, ['Work']);
    const tag = database.noteTags(note.id)[0];
    const results = await previews('all', tag.id, '%_\\', 'title');
    expect(results[0].plain_text).toContain('%_\\');
    expect(results[0].plain_text.length).toBeLessThanOrEqual(240);
    expect(results[0].content).toBeUndefined();
    expect(await previews('all', tag.id, 'absent', 'title')).toEqual([]);
  });
});

test('upgrades a v2 database with existing attachments and preferences', () => {
  const db = loadDatabase();
  db.db.execSync(`
    PRAGMA user_version=2;
    CREATE TABLE notes(id TEXT PRIMARY KEY,title TEXT);
    INSERT INTO notes VALUES('old','Legacy');
    CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT);
    INSERT INTO preferences VALUES('theme','dark');
    CREATE TABLE attachments(id TEXT PRIMARY KEY,note_id TEXT,name TEXT,uri TEXT);
    INSERT INTO attachments VALUES('file','old','a.pdf','file:///old.pdf');
  `);
  db.initializeDatabase();
  expect(db.attachmentsFor('old')[0]).toMatchObject({
    id: 'file',
    uri: 'file:///old.pdf',
    digest: null,
  });
  expect(db.getPreference('theme')).toBe('dark');
  expect(db.getNote('old').title).toBe('Legacy');
});
