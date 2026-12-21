import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) =>
  readFileSync(resolve(__dirname, path), 'utf8').replace(/\r\n/g, '\n');
const normalise = (sql: string) => sql.replace(/\s+/g, ' ').trim();

const TABLE =
  'CREATE TABLE auth_app_codes ( ' +
  'code_hash CHAR(64) PRIMARY KEY, ' +
  'user_id VARCHAR(36) NOT NULL, ' +
  'client_id VARCHAR(64) NOT NULL, ' +
  'redirect_uri VARCHAR(255) NOT NULL, ' +
  'code_challenge CHAR(43) NOT NULL, ' +
  'expires_at TIMESTAMP NOT NULL, ' +
  'used_at TIMESTAMP NULL, ' +
  'created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
  'INDEX idx_auth_app_codes_user_id (user_id), ' +
  'INDEX idx_auth_app_codes_expires_at (expires_at), ' +
  'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE );';

describe('migration 051 (auth app codes)', () => {
  const migration = read(
    '../../../../data/migrations/051_create_auth_app_codes.sql',
  );
  const sql = normalise(migration.replace(/^--.*$/gm, ''));
  const snapshot = normalise(read('../../../../data/community.sql'));

  it('creates the table with its key, both indexes and the cascade, and nothing else', () => {
    expect(sql).toBe(TABLE);
  });

  it('is mirrored in the snapshot, with the version recorded', () => {
    expect(snapshot).toContain(TABLE);
    expect(snapshot.indexOf(TABLE)).toBeGreaterThan(
      snapshot.indexOf('CREATE TABLE users ('),
    );
    expect(snapshot).toContain(
      "('050_create_community_removal_reasons'), ('051_create_auth_app_codes')",
    );
  });
});
