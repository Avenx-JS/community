import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) =>
  readFileSync(resolve(__dirname, path), 'utf8').replace(/\r\n/g, '\n');
const normalise = (sql: string) => sql.replace(/\s+/g, ' ').trim();

const COLUMN =
  'ALTER TABLE push_subscriptions ADD COLUMN session_id VARCHAR(36) NULL DEFAULT NULL;';

// Applied through the real runner in live-notifications.mysql.spec.ts.
describe('migration 052 (sessions of push subscriptions)', () => {
  const sql = normalise(
    read(
      '../../../../data/migrations/052_bind_push_subscriptions_to_sessions.sql',
    ).replace(/^--.*$/gm, ''),
  );
  const snapshot = normalise(read('../../../../data/community.sql'));

  it('adds the column, NULL for existing subscriptions, and nothing else', () => {
    expect(sql).toBe(COLUMN);
  });

  it('is mirrored in the snapshot, with the version recorded', () => {
    expect(snapshot).toContain(
      `-- The session of a push subscription (052_bind_push_subscriptions_to_sessions). ${COLUMN}`,
    );
    expect(snapshot).toContain(
      "('051_create_auth_app_codes'), ('052_bind_push_subscriptions_to_sessions')",
    );
  });
});
