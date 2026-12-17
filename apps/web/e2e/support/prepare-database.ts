// Builds the scratch database from the full-install snapshot and the
// migrations, as a fresh installation would. Runs before the API starts:
//   node e2e/support/prepare-database.ts
// It uses the compiled API (npm run build in apps/api) for the script runner.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { API_DIR, connect, DATA_DIR, DATABASE, requireFromApi } from './environment.ts';

// Properties, not methods: they are taken off the module object.
interface SqlScript {
  runSqlScript: (
    connection: { query(sql: string): Promise<unknown> },
    sql: string,
  ) => Promise<void>;
}

interface Migrations {
  loadMigrations: (directory: string) => Promise<unknown[]>;
  runMigrations: (
    connection: object,
    migrations: unknown[],
    log: (message: string) => void,
  ) => Promise<void>;
}

const { runSqlScript } = requireFromApi(
  resolve(API_DIR, 'dist/database/sql-script.js'),
) as SqlScript;
const { loadMigrations, runMigrations } = requireFromApi(
  resolve(API_DIR, 'dist/database/migrate.js'),
) as Migrations;

// The snapshot creates and selects its own database; this one is used instead.
const snapshot = (await readFile(resolve(DATA_DIR, 'community.sql'), 'utf8')).replace(
  /^CREATE DATABASE[^;]*;\s*USE community;/,
  '',
);

const connection = await connect();
try {
  await connection.query(`DROP DATABASE IF EXISTS \`${DATABASE}\``);
  await connection.query(`CREATE DATABASE \`${DATABASE}\``);
  await connection.query(`USE \`${DATABASE}\``);
  await runSqlScript(connection, snapshot);
  await runMigrations(
    {
      execute: (sql: string, values?: string[]) => connection.execute(sql, values),
      query: (sql: string) => connection.query(sql),
      end: () => connection.end(),
    },
    await loadMigrations(resolve(DATA_DIR, 'migrations')),
    // Only what it changes: on a current snapshot, nothing.
    (line) => {
      if (!line.startsWith('Skipped')) {
        console.log(line);
      }
    },
  );
  console.log(`Database ${DATABASE} is ready.`);
} finally {
  await connection.end();
}
