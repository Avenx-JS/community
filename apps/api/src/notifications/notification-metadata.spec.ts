import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertNotificationEntry,
  buildNotificationMetadata,
  NOTIFICATION_SUBJECT_TYPES,
  NOTIFICATION_TYPES,
  type NotificationEntry,
} from './notification-metadata';
import {
  enumThrough,
  NOTIFICATION_SUBJECT_TYPE_ADDITIONS,
  NOTIFICATION_TYPE_ADDITIONS,
} from '../database/enum-history';

const privateFields = {
  email: 'private@example.com',
  password_hash: 'private-hash',
  token: 'secret-token',
  body: 'full comment text',
  moderator_username: 'the_moderator',
  unexpected: 'discard me',
};

const community = {
  actorId: 'actor-1',
  subjectId: 'subject-1',
  communityId: 'community-1',
  recipientId: 'recipient-1',
};

const platform = {
  actorId: null,
  subjectId: 'subject-1',
  communityId: null,
  recipientId: 'recipient-1',
};

// Builds from untyped metadata, as a producer bug or a cast would.
const build = (entry: Omit<NotificationEntry, 'metadata'>, metadata: unknown) =>
  buildNotificationMetadata({ ...entry, metadata } as NotificationEntry);

describe('buildNotificationMetadata', () => {
  it.each([
    [
      { ...community, type: 'post_comment', subjectType: 'comment' },
      {
        actor_username: 'alice',
        community_name: 'gardening',
        post_id: 'post-1',
        post_title: 'First tomatoes',
        excerpt: 'Mine ripened early.',
      },
    ],
    [
      { ...community, type: 'comment_reply', subjectType: 'comment' },
      {
        actor_username: 'alice',
        community_name: 'gardening',
        post_id: 'post-1',
        parent_comment_id: 'comment-1',
        post_title: 'First tomatoes',
        excerpt: 'Same here.',
      },
    ],
    [
      { ...community, type: 'community_post', subjectType: 'post' },
      {
        actor_username: 'alice',
        community_name: 'gardening',
        post_title: 'First tomatoes',
        excerpt: 'Pictures inside.',
      },
    ],
    [
      { ...platform, type: 'report_resolved', subjectType: 'report' },
      { status: 'resolved' },
    ],
    [
      { ...platform, type: 'restriction_applied', subjectType: 'restriction' },
      {
        restriction_type: 'suspension',
        expires_at: '2026-11-01T00:00:00.000Z',
      },
    ],
    [
      { ...platform, type: 'restriction_lifted', subjectType: 'restriction' },
      { restriction_type: 'ban' },
    ],
    [
      {
        ...community,
        actorId: null,
        type: 'content_removed',
        subjectType: 'comment',
      },
      {
        community_name: 'gardening',
        post_title: 'First tomatoes',
        excerpt: 'Removed text.',
      },
    ],
  ] as const)(
    'keeps the allowed fields and drops unknown ones for %o',
    (entry, metadata) => {
      const result = build(entry, { ...metadata, ...privateFields });

      expect(result).toEqual(metadata);
      expect(JSON.stringify(result)).not.toMatch(
        /email|password|hash|token|body|moderator|unexpected/i,
      );
    },
  );

  it('drops fields that belong to other types', () => {
    expect(
      build(
        { ...community, type: 'community_post', subjectType: 'post' },
        { post_title: 'T', post_id: 'post-1', parent_comment_id: 'c-1' },
      ),
    ).toEqual({ post_title: 'T' });
    expect(
      build(
        { ...platform, type: 'restriction_lifted', subjectType: 'restriction' },
        {
          restriction_type: 'ban',
          expires_at: '2026-11-01T00:00:00.000Z',
          actor_username: 'admin',
        },
      ),
    ).toEqual({ restriction_type: 'ban' });
  });

  it('never stores an actor username for content_removed', () => {
    expect(
      build(
        { ...platform, type: 'content_removed', subjectType: 'post' },
        { actor_username: 'the_moderator', post_title: 'T' },
      ),
    ).toEqual({ post_title: 'T' });
  });

  it('returns null when nothing survives', () => {
    const entry = {
      ...community,
      type: 'post_comment',
      subjectType: 'comment',
    } as const;
    expect(build(entry, undefined)).toBeNull();
    expect(build(entry, {})).toBeNull();
    expect(build(entry, { unexpected: 'x' })).toBeNull();
  });

  it('caps post_title at 300 code points without splitting characters', () => {
    const result = build(
      { ...community, type: 'community_post', subjectType: 'post' },
      { post_title: '🍅'.repeat(301), excerpt: 'é'.repeat(201) },
    );

    expect(result?.post_title).toBe(`${'🍅'.repeat(299)}…`);
    expect(Array.from(result?.post_title ?? '')).toHaveLength(300);
    expect(result?.excerpt).toBe(`${'é'.repeat(199)}…`);
    expect(result?.post_title).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/,
    );
  });

  it('keeps snapshots at exactly the cap unchanged', () => {
    const result = build(
      { ...community, type: 'community_post', subjectType: 'post' },
      { post_title: '🍅'.repeat(300), excerpt: 'x'.repeat(200) },
    );

    expect(result?.post_title).toBe('🍅'.repeat(300));
    expect(result?.excerpt).toBe('x'.repeat(200));
  });

  it.each(['', 'a b', 'post/1', 'x'.repeat(37), "1' OR '1'='1"])(
    'rejects malformed identifier %p',
    (postId) => {
      expect(() =>
        build(
          { ...community, type: 'post_comment', subjectType: 'comment' },
          { post_id: postId },
        ),
      ).toThrow('Invalid notification metadata field: post_id');
    },
  );

  it.each([
    '2026-11-01',
    '2026-11-01 00:00:00',
    '2026-13-01T00:00:00Z',
    'tomorrow',
  ])('rejects malformed expires_at %p', (expiresAt) => {
    expect(() =>
      build(
        {
          ...platform,
          type: 'restriction_applied',
          subjectType: 'restriction',
        },
        { restriction_type: 'suspension', expires_at: expiresAt },
      ),
    ).toThrow('Invalid notification metadata field: expires_at');
  });

  it('rejects values outside their enums and non-string values', () => {
    expect(() =>
      build(
        { ...platform, type: 'report_resolved', subjectType: 'report' },
        { status: 'open' },
      ),
    ).toThrow('Invalid notification metadata field: status');
    expect(() =>
      build(
        { ...platform, type: 'restriction_lifted', subjectType: 'restriction' },
        { restriction_type: 'warning' },
      ),
    ).toThrow('Invalid notification metadata field: restriction_type');
    expect(() =>
      build(
        { ...community, type: 'post_comment', subjectType: 'comment' },
        { excerpt: { html: '<b>' } },
      ),
    ).toThrow('Invalid notification metadata field: excerpt');
  });

  it('rejects names that exceed their source column', () => {
    const entry = {
      ...community,
      type: 'post_comment',
      subjectType: 'comment',
    } as const;
    expect(() => build(entry, { actor_username: 'a'.repeat(51) })).toThrow(
      'Invalid notification metadata field: actor_username',
    );
    expect(() => build(entry, { community_name: '' })).toThrow(
      'Invalid notification metadata field: community_name',
    );
  });

  it.each([null, 'text', 42, ['alice']])(
    'throws TypeError for non-object metadata %p',
    (value) => {
      expect(() =>
        build(
          { ...community, type: 'post_comment', subjectType: 'comment' },
          value,
        ),
      ).toThrow(new TypeError('Notification metadata must be an object'));
    },
  );
});

describe('assertNotificationEntry', () => {
  it('accepts content_removed for both posts and comments', () => {
    for (const subjectType of ['post', 'comment'] as const) {
      expect(() =>
        assertNotificationEntry({
          ...platform,
          communityId: 'community-1',
          type: 'content_removed',
          subjectType,
          metadata: {},
        }),
      ).not.toThrow();
    }
  });

  it('keeps removal_reason_title and removal_reason_message on content_removed', () => {
    const metadata = buildNotificationMetadata({
      ...platform,
      communityId: 'community-1',
      type: 'content_removed',
      subjectType: 'post',
      metadata: {
        post_title: 'Title',
        removal_reason_title: 'Spam',
        removal_reason_message: 'Please follow the community rules.',
      },
    });
    expect(metadata).toEqual({
      post_title: 'Title',
      removal_reason_title: 'Spam',
      removal_reason_message: 'Please follow the community rules.',
    });
  });

  it.each([
    ['type', { type: 'vote' }],
    ['subject type', { subjectType: 'community' }],
    ['subject type', { subjectType: 'post' }],
    ['actor', { actorId: null }],
    ['community', { communityId: null }],
    ['identifier', { subjectId: '' }],
  ])('rejects a mismatched %s', (_, override) => {
    expect(() =>
      assertNotificationEntry({
        ...community,
        type: 'post_comment',
        subjectType: 'comment',
        metadata: { post_id: 'p', post_title: 't', excerpt: 'e' },
        ...override,
      } as unknown as NotificationEntry),
    ).toThrow(TypeError);
  });
});

// Appended after migration 010: see enum-history.ts.
const APPENDED_TYPES = NOTIFICATION_TYPE_ADDITIONS.flatMap(
  ([, members]) => members,
);
const read = (path: string) =>
  readFileSync(resolve(__dirname, path), 'utf8').replace(/\s+/g, ' ');

describe('notification enums', () => {
  it('match the notifications table definition in migration 010', () => {
    const migration = readFileSync(
      resolve(
        __dirname,
        '../../../../data/migrations/010_create_notifications.sql',
      ),
      'utf8',
    );
    const enumValues = (column: string) => {
      const definition =
        new RegExp(`\\b${column} ENUM\\(([^)]*)\\)`).exec(migration)?.[1] ?? '';
      return Array.from(
        definition.matchAll(/'([a-z_]+)'/g),
        ([, value]) => value,
      );
    };

    // Later migrations append, last: 042, then 043.
    expect(enumValues('type')).toEqual(
      NOTIFICATION_TYPES.filter((type) => !APPENDED_TYPES.includes(type)),
    );
    expect(NOTIFICATION_TYPES.slice(-APPENDED_TYPES.length)).toEqual(
      APPENDED_TYPES,
    );
    expect(enumValues('subject_type')).toEqual(
      enumThrough(
        NOTIFICATION_SUBJECT_TYPES,
        NOTIFICATION_SUBJECT_TYPE_ADDITIONS,
        '010',
      ),
    );
  });

  it.each([
    ['042', '042_add_community_ownership_transfer.sql'],
    ['043', '043_add_moderator_step_down.sql'],
    ['044', '044_add_admin_community_ownership.sql'],
    ['045', '045_add_mentions.sql'],
    ['046', '046_create_modmail.sql'],
    ['047', '047_create_user_follows.sql'],
    ['048', '048_create_appeals.sql'],
  ])('match migration %s, appended only', (version, file) => {
    const list = enumThrough(
      NOTIFICATION_TYPES,
      NOTIFICATION_TYPE_ADDITIONS,
      version,
    )
      .map((type) => `'${type}'`)
      .join(', ');
    // Ends the statement, or another MODIFY of the table follows (046).
    expect(read(`../../../../data/migrations/${file}`)).toMatch(
      new RegExp(
        `ALTER TABLE notifications MODIFY COLUMN type ENUM\\( ${list} \\) NOT NULL[,;]`,
      ),
    );
  });

  it('match the snapshot', () => {
    const list = NOTIFICATION_TYPES.map((type) => `'${type}'`).join(', ');
    expect(read('../../../../data/community.sql')).toContain(
      `type ENUM( ${list} ) NOT NULL`,
    );
  });
});

// Field by field: a moderation notification stores what happened and never
// who decided it or why, whatever a producer passes in.
describe('moderation notification metadata allowlist', () => {
  const adminOnly = {
    resolution: 'user_banned',
    resolution_note: 'internal note',
    reviewed_by: 'admin-1',
    reported_user_id: 'target-1',
    reason: 'Spam',
    lift_reason: 'Appeal accepted',
    created_by: 'admin-1',
    lifted_by: 'admin-1',
    report_id: 'report-1',
    actor_username: 'the_admin',
  };
  const cases: Array<[NotificationEntry, Record<string, string>]> = [
    [
      {
        recipientId: 'reporter',
        type: 'report_resolved',
        actorId: null,
        subjectType: 'report',
        subjectId: 'report-1',
        communityId: null,
        metadata: { status: 'resolved' },
      },
      { status: 'resolved' },
    ],
    [
      {
        recipientId: 'target',
        type: 'restriction_applied',
        actorId: null,
        subjectType: 'restriction',
        subjectId: 'restriction-1',
        communityId: null,
        metadata: {
          restriction_type: 'suspension',
          expires_at: '2026-11-01T00:00:00.000Z',
        },
      },
      {
        restriction_type: 'suspension',
        expires_at: '2026-11-01T00:00:00.000Z',
      },
    ],
    [
      {
        recipientId: 'target',
        type: 'restriction_applied',
        actorId: null,
        subjectType: 'restriction',
        subjectId: 'restriction-1',
        communityId: null,
        metadata: { restriction_type: 'ban' },
      },
      { restriction_type: 'ban' },
    ],
    [
      {
        recipientId: 'target',
        type: 'restriction_lifted',
        actorId: null,
        subjectType: 'restriction',
        subjectId: 'restriction-1',
        communityId: null,
        metadata: { restriction_type: 'ban' },
      },
      { restriction_type: 'ban' },
    ],
    [
      {
        recipientId: 'author',
        type: 'content_removed',
        actorId: null,
        subjectType: 'post',
        subjectId: 'post-1',
        communityId: 'community-1',
        metadata: { post_title: 'Gone' },
      },
      { post_title: 'Gone' },
    ],
    [
      {
        recipientId: 'author',
        type: 'content_removed',
        actorId: null,
        subjectType: 'comment',
        subjectId: 'comment-1',
        communityId: 'community-1',
        metadata: { excerpt: 'Gone too' },
      },
      { excerpt: 'Gone too' },
    ],
  ];

  it.each(cases)(
    'stores only the allowlisted keys for $type',
    (entry, expected) => {
      const stuffed = {
        ...entry,
        metadata: { ...entry.metadata, ...adminOnly },
      } as NotificationEntry;

      expect(buildNotificationMetadata(stuffed)).toEqual(expected);
    },
  );

  it.each(cases)('rejects an actor on $type', (entry) => {
    expect(() =>
      assertNotificationEntry({
        ...entry,
        actorId: 'admin-1',
      } as unknown as NotificationEntry),
    ).toThrow(TypeError);
  });
});
