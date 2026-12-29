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
  let failToOpen = true;
  return {
    openDatabaseSync: () => {
      if (failToOpen) throw new Error('test open failure');
      return adapter;
    },
    allowOpen: () => { failToOpen = false; },
  };
});

test('surfaces database open errors and can retry without resetting data', () => {
  let database;
  let sqlite;
  jest.isolateModules(() => {
    database = require('./database');
    sqlite = require('expo-sqlite');
  });

  expect(() => database.initializeDatabase()).toThrow(/could not initialize its local database/);
  expect(database.isDatabaseInitialized()).toBe(false);

  sqlite.allowOpen();
  database.initializeDatabase();
  expect(database.getPreference('theme', 'system')).toBe('system');
});
