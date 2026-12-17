import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const snapshot = readFileSync(
  resolve(__dirname, '../../../../data/community.sql'),
  'utf8',
);

// Compared in lower case, as a MySQL server on Windows or macOS does.
function createdTables(sql: string): string[] {
  return [
    ...sql.matchAll(
      /^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?(\w+)`?/gim,
    ),
  ].map((match) => match[1].toLowerCase());
}

const duplicates = (names: string[]) =>
  names.filter((name, index) => names.indexOf(name) !== index);

// data/community.sql is loaded with the mysql client, which stops at the first
// error: a second CREATE TABLE of the same name (1050) leaves a fresh
// installation half built. The specs that run the file need a real server and
// are skipped by default, so this check reads the text.
describe('data/community.sql', () => {
  it('creates every table once', () => {
    const tables = createdTables(snapshot);
    expect(tables).toContain('community_bans');
    expect(duplicates(tables)).toEqual([]);
  });

  it.each([
    'CREATE TABLE a (id INT);\r\nCREATE TABLE a (id INT);',
    'CREATE TABLE a (id INT);\nCREATE TABLE IF NOT EXISTS `A` (id INT);',
  ])('would notice the duplicate in %j', (sql) => {
    expect(duplicates(createdTables(sql))).toEqual(['a']);
  });
});
