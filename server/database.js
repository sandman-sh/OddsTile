import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function prepareDatabase(database, connect, schema) {
  if (!connect) {
    if (database !== ':memory:') mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(database);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 4000; PRAGMA foreign_keys = ON;');
    db.exec(schema);
    return (sql) => db.prepare(sql);
  }

  let opened;
  async function execute(sql, args) {
    opened ??= Promise.resolve().then(async () => {
      const client = connect();
      await client.executeMultiple(schema);
      return client;
    }).catch((error) => {
      opened = undefined;
      throw error;
    });
    const client = await opened;
    return client.execute({ sql, args });
  }

  return (sql) => ({
    get: async (...args) => (await execute(sql, args)).rows[0],
    all: async (...args) => (await execute(sql, args)).rows,
    run: (...args) => execute(sql, args),
  });
}
