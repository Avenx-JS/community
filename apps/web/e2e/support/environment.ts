import { createRequire } from 'node:module';
import { resolve } from 'node:path';

/** The ports of the API and the web client under test, apart from the development ones. */
export const API_PORT = Number(process.env['E2E_API_PORT'] ?? 3100);
export const WEB_PORT = 4300;
export const API_URL = `http://127.0.0.1:${API_PORT}`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;

/**
 * The scratch database the run starts from scratch in. Its name must end in
 * `_e2e`: the run drops it, and must never drop a database that matters.
 */
export const DATABASE = process.env['E2E_MYSQL_DATABASE'] ?? 'community_e2e';
if (!DATABASE.endsWith('_e2e')) {
  throw new Error(`E2E_MYSQL_DATABASE must end in _e2e, not ${DATABASE}`);
}

/** The MySQL server, from the same MYSQL_* variables the API reads. */
export const MYSQL = {
  host: process.env['MYSQL_HOST'] ?? '127.0.0.1',
  port: Number(process.env['MYSQL_PORT'] ?? 3306),
  user: process.env['MYSQL_USER'] ?? 'root',
  password: process.env['MYSQL_PASSWORD'] ?? '',
};

export const API_DIR = resolve(import.meta.dirname, '../../../api');
export const DATA_DIR = resolve(import.meta.dirname, '../../../../data');

/** Loads a package the API depends on, such as mysql2: the web client does not. */
export const requireFromApi = createRequire(resolve(API_DIR, 'package.json'));

/** The part of a mysql2 connection that the e2e code uses. */
export interface Connection {
  query(sql: string, values?: unknown[]): Promise<[unknown, unknown]>;
  execute(sql: string, values?: unknown[]): Promise<[unknown, unknown]>;
  end(): Promise<void>;
}

export async function connect(options: { database?: string } = {}): Promise<Connection> {
  const mysql = requireFromApi('mysql2/promise') as {
    createConnection(config: object): Promise<Connection>;
  };
  return mysql.createConnection({
    ...MYSQL,
    ...options,
    // As the API does (src/database/mysql-public-key.ts).
    allowPublicKeyRetrieval: true,
    multipleStatements: true,
  });
}
