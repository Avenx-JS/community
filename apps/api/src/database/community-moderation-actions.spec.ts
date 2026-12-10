import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  COMMUNITY_MODERATION_ACTIONS,
  COMMUNITY_MODERATION_TARGETS,
} from '../communities/community-moderation-log.service';
import {
  appendedBy,
  COMMUNITY_MODERATION_ACTION_ADDITIONS,
  COMMUNITY_MODERATION_TARGET_ADDITIONS,
  enumThrough,
} from './enum-history';

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8');
const normalise = (sql: string) => sql.replace(/\s+/g, ' ').trim();
const enumList = (values: readonly string[]) =>
  values.map((value) => `'${value}'`).join(', ');

const TABLE = /CREATE TABLE community_moderation_actions \(([\s\S]*?)\n\);/;

// Added by migration 023; 021 is released and append-only.
const ADDED_ACTIONS = ['community_updated', 'community_deleted'];
// Added by migration 036 (community report review), after 023's.
const ACTIONS_036 = ['report_approved', 'report_removed'];
// Added by migration 038 (community settings), after 036's.
const ACTIONS_038 = [
  'moderator_invited',
  'moderator_invite_revoked',
  'moderator_invite_declined',
  'join_request_approved',
  'join_request_denied',
];
// From 042 on, see enum-history.ts.
const ACTIONS_THROUGH_038 = enumThrough(
  COMMUNITY_MODERATION_ACTIONS,
  COMMUNITY_MODERATION_ACTION_ADDITIONS,
  '041',
);
const ACTIONS_THROUGH_036 = ACTIONS_THROUGH_038.filter(
  (action) => !ACTIONS_038.includes(action),
);
const ACTIONS_THROUGH_023 = ACTIONS_THROUGH_036.filter(
  (action) => !ACTIONS_036.includes(action),
);
const ADDED_TARGETS = ['community'];
const TARGETS_THROUGH_023 = enumThrough(
  COMMUNITY_MODERATION_TARGETS,
  COMMUNITY_MODERATION_TARGET_ADDITIONS,
  '023',
);
const ORIGINAL_ACTIONS = ACTIONS_THROUGH_023.filter(
  (action) => !ADDED_ACTIONS.includes(action),
);
const ORIGINAL_TARGETS = TARGETS_THROUGH_023.filter(
  (target) => !ADDED_TARGETS.includes(target),
);

const snapshot = read('../../../../data/community.sql');

describe('migration 021 (community moderation actions)', () => {
  const migration = read(
    '../../../../data/migrations/021_create_community_moderation_actions.sql',
  );
  const sql = normalise(migration.replace(/^--.*$/gm, ''));
  const table = normalise(TABLE.exec(migration)?.[1] ?? '');

  it('creates only the table', () => {
    expect(sql.split(';').filter((statement) => statement.trim())).toHaveLength(
      1,
    );
    expect(sql).toMatch(/^CREATE TABLE community_moderation_actions \(/);
  });

  it('declares the original enums, which the constants extend only by appending', () => {
    expect(
      COMMUNITY_MODERATION_ACTIONS.slice(0, ORIGINAL_ACTIONS.length),
    ).toEqual(ORIGINAL_ACTIONS);
    expect(table).toContain(
      `action ENUM( ${enumList(ORIGINAL_ACTIONS)} ) NOT NULL`,
    );
    expect(table).toContain(
      `target_type ENUM(${enumList(ORIGINAL_TARGETS)}) NOT NULL`,
    );
  });

  it('snapshots the actor and keeps polymorphic targets unlinked', () => {
    expect(table).toContain('actor_id VARCHAR(36) NULL');
    expect(table).toContain('actor_username VARCHAR(50) NOT NULL');
    expect(table).toContain(
      'FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE',
    );
    expect(table).toContain(
      'FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL',
    );
    expect(table.match(/FOREIGN KEY/g)).toHaveLength(2);
    expect(table).not.toMatch(/FOREIGN KEY\s*\(\s*target_id\s*\)/i);
  });

  it('declares exactly the four lookup indexes', () => {
    expect(
      table.match(/INDEX idx_community_moderation_actions_\w+ \([^)]*\)/g),
    ).toEqual([
      'INDEX idx_community_moderation_actions_community (community_id, created_at, id)',
      'INDEX idx_community_moderation_actions_actor (community_id, actor_username, created_at)',
      'INDEX idx_community_moderation_actions_action (community_id, action, created_at)',
      'INDEX idx_community_moderation_actions_target (target_type, target_id, created_at)',
    ]);
  });

  it('states re-run safety', () => {
    expect(migration).toMatch(
      /Not safely re-runnable: if the table exists but this version is unrecorded,\r?\n-- drop community_moderation_actions and run this migration again\./,
    );
  });
});

describe('migration 023 (community moderation community actions)', () => {
  const migration = read(
    '../../../../data/migrations/023_add_community_moderation_community_actions.sql',
  );
  const sql = normalise(migration.replace(/^--.*$/gm, ''));

  it('appends the community actions and target to both enums', () => {
    expect(sql).toBe(
      'ALTER TABLE community_moderation_actions ' +
        `MODIFY COLUMN action ENUM( ${enumList(ACTIONS_THROUGH_023)} ) NOT NULL, ` +
        `MODIFY COLUMN target_type ENUM(${enumList(TARGETS_THROUGH_023)}) NOT NULL;`,
    );
  });

  it('states re-run safety', () => {
    expect(migration).toMatch(/Safe to re-run/);
  });
});

describe('community_moderation_actions in the snapshot', () => {
  it('is 021 with the enums of 023', () => {
    const migration = read(
      '../../../../data/migrations/021_create_community_moderation_actions.sql',
    );
    const expected = normalise(TABLE.exec(migration)?.[1] ?? '')
      .replace(
        `action ENUM( ${enumList(ORIGINAL_ACTIONS)} )`,
        `action ENUM( ${enumList(COMMUNITY_MODERATION_ACTIONS)} )`,
      )
      .replace(
        `target_type ENUM(${enumList(ORIGINAL_TARGETS)})`,
        `target_type ENUM(${enumList(COMMUNITY_MODERATION_TARGETS)})`,
      );
    expect(normalise(TABLE.exec(snapshot)?.[1] ?? '')).toBe(expected);
  });

  it('records 021 through 023 in order', () => {
    expect(normalise(snapshot)).toContain(
      "('020_add_user_account_deletion'), ('021_create_community_moderation_actions'), " +
        "('022_add_community_deletion'), ('023_add_community_moderation_community_actions')",
    );
  });
});

describe('migration 036 (community report review) on the moderation log', () => {
  const migration = normalise(
    read(
      '../../../../data/migrations/036_add_community_report_review.sql',
    ).replace(/^--.*$/gm, ''),
  );

  it('appends the report actions to the action enum, last', () => {
    expect(ACTIONS_THROUGH_036.slice(-2)).toEqual(ACTIONS_036);
    expect(migration).toContain(
      'ALTER TABLE community_moderation_actions ' +
        `MODIFY COLUMN action ENUM( ${enumList(ACTIONS_THROUGH_036)} ) NOT NULL;`,
    );
  });
});

describe('migration 038 (community settings) on the moderation log', () => {
  const migration = normalise(
    read('../../../../data/migrations/038_add_community_settings.sql').replace(
      /^--.*$/gm,
      '',
    ),
  );

  it('appends the invitation and join-request actions to the action enum, last', () => {
    expect(ACTIONS_THROUGH_038.slice(-5)).toEqual(ACTIONS_038);
    expect(migration).toContain(
      'ALTER TABLE community_moderation_actions ' +
        `MODIFY COLUMN action ENUM( ${enumList(ACTIONS_THROUGH_038)} ) NOT NULL;`,
    );
  });
});

describe('migrations from 042 on, on the moderation log', () => {
  const MIGRATIONS = [
    ['042', '042_add_community_ownership_transfer.sql'],
    ['043', '043_add_moderator_step_down.sql'],
    ['044', '044_add_admin_community_ownership.sql'],
    ['049', '049_create_community_user_notes.sql'],
  ] as const;

  it.each(MIGRATIONS)(
    'migration %s appends its actions to the action enum, last',
    (version, file) => {
      const through = enumThrough(
        COMMUNITY_MODERATION_ACTIONS,
        COMMUNITY_MODERATION_ACTION_ADDITIONS,
        version,
      );
      const appended = appendedBy(
        COMMUNITY_MODERATION_ACTION_ADDITIONS,
        version,
      );
      expect(through.slice(-appended.length)).toEqual(appended);
      expect(
        normalise(
          read(`../../../../data/migrations/${file}`).replace(/^--.*$/gm, ''),
        ),
      ).toContain(
        'ALTER TABLE community_moderation_actions ' +
          `MODIFY COLUMN action ENUM( ${enumList(through)} ) NOT NULL;`,
      );
    },
  );

  it('migration 050 appends its actions and target_type to both enums, last', () => {
    const actionsThrough050 = enumThrough(
      COMMUNITY_MODERATION_ACTIONS,
      COMMUNITY_MODERATION_ACTION_ADDITIONS,
      '050',
    );
    const targetsThrough050 = enumThrough(
      COMMUNITY_MODERATION_TARGETS,
      COMMUNITY_MODERATION_TARGET_ADDITIONS,
      '050',
    );
    expect(actionsThrough050.slice(-4)).toEqual(
      appendedBy(COMMUNITY_MODERATION_ACTION_ADDITIONS, '050'),
    );
    expect(targetsThrough050.slice(-1)).toEqual(
      appendedBy(COMMUNITY_MODERATION_TARGET_ADDITIONS, '050'),
    );
    const sql050 = normalise(
      read('../../../../data/migrations/050_create_community_removal_reasons.sql').replace(
        /^--.*$/gm,
        '',
      ),
    );
    expect(sql050).toContain(
      'ALTER TABLE community_moderation_actions ' +
        `MODIFY COLUMN action ENUM( ${enumList(actionsThrough050)} ) NOT NULL, ` +
        `MODIFY COLUMN target_type ENUM( ${enumList(targetsThrough050)} ) NOT NULL;`,
    );
  });

  it('accounts for every member in the history', () => {
    expect(
      enumThrough(
        COMMUNITY_MODERATION_ACTIONS,
        COMMUNITY_MODERATION_ACTION_ADDITIONS,
        '999',
      ),
    ).toEqual([...COMMUNITY_MODERATION_ACTIONS]);
  });
});
