import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test, type TestingModule } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createConnection, type Connection, type Pool } from 'mysql2/promise';
import { MYSQL_POOL } from '../auth/auth.service';
import { COMMUNITY_ACCESS_SQL } from '../common/community-visibility';
import { DatabaseModule } from './database.module';
import { MYSQL_CHARSET } from './mysql-charset';
import { runSqlScript } from './sql-script';

const compileModule = () =>
  Test.createTestingModule({ imports: [DatabaseModule] }).compile();

// The pool the API really uses. The other MySQL specs build their own, so an
// option missing from this one would not fail them.
describe('DatabaseModule', () => {
  it("connects with the tables' collation, not the mysql2 default", async () => {
    const module = await compileModule();
    const pool = module.get<Pool>(MYSQL_POOL);
    try {
      // The collation id mysql2 will send; creating a pool opens no
      // connection. 255 is utf8mb4_0900_ai_ci.
      const { config } = pool.pool as unknown as {
        config: { connectionConfig: { charsetNumber: number } };
      };
      expect(config.connectionConfig.charsetNumber).toBe(255);
    } finally {
      await pool.end();
    }
  });
});

// Opt in with MYSQL_INTEGRATION_TEST=true and MYSQL_* credentials that may
// create and drop scratch databases; skipped otherwise.
const integration =
  process.env.MYSQL_INTEGRATION_TEST === 'true' ? describe : describe.skip;

integration('DatabaseModule (MySQL)', () => {
  const database = `database_module_${randomBytes(4).toString('hex')}`;
  const configured = process.env.MYSQL_DATABASE;
  let admin: Connection;
  let module: TestingModule;
  let pool: Pool;

  beforeAll(async () => {
    const snapshot = readFileSync(
      resolve(__dirname, '../../../../data/community.sql'),
      'utf8',
    ).replace(/^CREATE DATABASE[^;]*;\s*USE community;/, '');
    admin = await createConnection({
      host: process.env.MYSQL_HOST ?? '127.0.0.1',
      port: Number(process.env.MYSQL_PORT ?? 3306),
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD,
      charset: MYSQL_CHARSET,
      multipleStatements: true,
    });
    await runSqlScript(
      admin,
      `CREATE DATABASE ${database}; USE ${database}; ${snapshot}`,
    );
    process.env.MYSQL_DATABASE = database;
    module = await compileModule();
    pool = module.get<Pool>(MYSQL_POOL);
  }, 180_000);

  afterAll(async () => {
    if (configured === undefined) {
      delete process.env.MYSQL_DATABASE;
    } else {
      process.env.MYSQL_DATABASE = configured;
    }
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${database}`);
    await admin?.end();
  }, 60_000);

  it('compares a CAST viewer id with the id columns', async () => {
    await expect(
      pool.execute(COMMUNITY_ACCESS_SQL, ['nobody', 'nowhere']),
    ).resolves.toEqual([[], expect.anything()]);
  });
});
