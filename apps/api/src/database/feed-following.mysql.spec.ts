import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createConnection,
  createPool,
  type Connection,
  type Pool,
  type RowDataPacket,
} from 'mysql2/promise';
import { CommunityModerationLogService } from '../communities/community-moderation-log.service';
import type { CommunityRuleAcceptanceService } from '../communities/community-rule-acceptance.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { FeedSource } from '../posts/dto/list-feed.dto';
import type { PostListSort } from '../posts/dto/post-listing-query.dto';
import {
  feedScopes,
  postListingStatements,
  PostsService,
} from '../posts/posts.service';
import { MYSQL_CHARSET } from './mysql-charset';
import { runSqlScript } from './sql-script';

const snapshot = readFileSync(
  resolve(__dirname, '../../../../data/community.sql'),
  'utf8',
).replace(/^CREATE DATABASE[^;]*;\s*USE community;/, '');

// GET /feed?source=following and source=all with the real service on a real
// server: which posts a follow may reveal, deduplication, every sort, paging,
// and the plans. Opt in with MYSQL_INTEGRATION_TEST=true and MYSQL_*
// credentials that may create and drop scratch databases; skipped otherwise.
const integration =
  process.env.MYSQL_INTEGRATION_TEST === 'true' ? describe : describe.skip;

// Each fixture post: author, community, and whether the reader's following
// and subscriptions feeds list it. Ranks differ per post and created_at is
// within the last 24 hours, so every sort, rising included, orders all of
// them and orders them differently.
const POSTS = {
  // friend is followed; c-pub is subscribed: both branches, listed once.
  'p-friend-pub': {
    author: 'friend',
    community: 'c-pub',
    following: true,
    subscriptions: true,
  },
  'p-friend-other': {
    author: 'friend',
    community: 'c-other',
    following: true,
    subscriptions: false,
  },
  'p-stranger-pub': {
    author: 'stranger',
    community: 'c-pub',
    following: false,
    subscriptions: true,
  },
  'p-stranger-other': {
    author: 'stranger',
    community: 'c-other',
    following: false,
    subscriptions: false,
  },
  // Private: only to members. reader moderates c-member without subscribing.
  'p-friend-private': {
    author: 'friend',
    community: 'c-private',
    following: false,
    subscriptions: false,
  },
  'p-friend-member': {
    author: 'friend',
    community: 'c-member',
    following: true,
    subscriptions: false,
  },
  // Restricted communities are readable by everyone; only posting is limited.
  'p-friend-restricted': {
    author: 'friend',
    community: 'c-restricted',
    following: true,
    subscriptions: false,
  },
  'p-friend-suspended': {
    author: 'friend',
    community: 'c-suspended',
    following: false,
    subscriptions: false,
  },
  'p-friend-deleted': {
    author: 'friend',
    community: 'c-deleted',
    following: false,
    subscriptions: false,
  },
  'p-friend-banned': {
    author: 'friend',
    community: 'c-banned',
    following: false,
    subscriptions: false,
  },
  // An expired ban no longer applies.
  'p-friend-expired-ban': {
    author: 'friend',
    community: 'c-expired-ban',
    following: true,
    subscriptions: false,
  },
  'p-friend-muted': {
    author: 'friend',
    community: 'c-muted',
    following: false,
    subscriptions: false,
  },
  'p-friend-nsfw': {
    author: 'friend',
    community: 'c-nsfw',
    following: false,
    subscriptions: false,
  },
  'p-friend-removed': {
    author: 'friend',
    community: 'c-other',
    following: false,
    subscriptions: false,
  },
  'p-friend-hidden': {
    author: 'friend',
    community: 'c-other',
    following: false,
    subscriptions: false,
  },
  // Labels are shown, not filtered, as on the subscriptions feed.
  'p-friend-spoiler': {
    author: 'friend',
    community: 'c-other',
    following: true,
    subscriptions: false,
  },
  // Followed, then blocked the reader (a race with the block's own unfollow).
  'p-blocker': {
    author: 'blocker',
    community: 'c-other',
    following: false,
    subscriptions: false,
  },
  // Followed, then blocked by the reader.
  'p-blocked': {
    author: 'blocked',
    community: 'c-other',
    following: false,
    subscriptions: false,
  },
  // Followed, then the account was deleted.
  'p-gone': {
    author: 'gone',
    community: 'c-other',
    following: false,
    subscriptions: false,
  },
} as const;
type PostId = keyof typeof POSTS;
const IDS = Object.keys(POSTS) as PostId[];

// Distinct, differently ordered ranks per post (index i).
const ranks = (i: number) => ({
  minutes: 10 + i * 7,
  score: (i * 5) % IDS.length,
  hot: ((i * 11) % IDS.length) + 0.5,
  rising: ((i * 13) % IDS.length) + 0.25,
});

const expected = (source: FeedSource) =>
  IDS.filter((id) =>
    source === 'all'
      ? POSTS[id].following || POSTS[id].subscriptions
      : POSTS[id][source],
  );

const ordered = (ids: PostId[], sort: PostListSort) => {
  const key = (id: PostId) => {
    const r = ranks(IDS.indexOf(id));
    return {
      new: -r.minutes,
      hot: r.hot,
      top: r.score,
      rising: r.rising,
    }[sort];
  };
  return [...ids].sort((a, b) => key(b) - key(a) || (b < a ? -1 : 1));
};

integration('GET /feed sources (MySQL)', () => {
  const database = `feed_following_${randomBytes(4).toString('hex')}`;
  const credentials = {
    host: process.env.MYSQL_HOST ?? '127.0.0.1',
    port: Number(process.env.MYSQL_PORT ?? 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    charset: MYSQL_CHARSET,
  };
  const accepting = {
    assertAcceptedOrThrow: () => Promise.resolve(),
  } as unknown as CommunityRuleAcceptanceService;
  let connection: Connection;
  let pool: Pool;
  let posts: PostsService;

  const rows = async (sql: string, values: unknown[] = []) =>
    (await connection.query<RowDataPacket[]>(sql, values))[0];
  const ids = async (source: FeedSource, sort: PostListSort = 'new') =>
    (await posts.findFeed({ source, sort, limit: 100 }, 'reader')).items.map(
      (item) => item.id,
    );

  beforeAll(async () => {
    connection = await createConnection({
      ...credentials,
      multipleStatements: true,
    });
    await runSqlScript(
      connection,
      `CREATE DATABASE ${database}; USE ${database}; ${snapshot}`,
    );
    await connection.query(`
      INSERT INTO users (id, username, email, password_hash) VALUES
        ('reader', 'reader', 'reader@example.test', 'x'),
        ('owner', 'owner', 'owner@example.test', 'x'),
        ('friend', 'friend', 'friend@example.test', 'x'),
        ('stranger', 'stranger', 'stranger@example.test', 'x'),
        ('blocker', 'blocker', 'blocker@example.test', 'x'),
        ('blocked', 'blocked', 'blocked@example.test', 'x'),
        ('gone', 'gone', 'gone@example.test', 'x');
      INSERT INTO communities (id, creator_id, name, visibility, nsfw) VALUES
        ('c-pub', 'owner', 'pub', 'public', FALSE),
        ('c-other', 'owner', 'other', 'public', FALSE),
        ('c-private', 'owner', 'private', 'private', FALSE),
        ('c-member', 'owner', 'member', 'private', FALSE),
        ('c-restricted', 'owner', 'restricted', 'restricted', FALSE),
        ('c-suspended', 'owner', 'suspended', 'public', FALSE),
        ('c-deleted', 'owner', 'deleted', 'public', FALSE),
        ('c-banned', 'owner', 'banned', 'public', FALSE),
        ('c-expired-ban', 'owner', 'expiredban', 'public', FALSE),
        ('c-muted', 'owner', 'muted', 'public', FALSE),
        ('c-nsfw', 'owner', 'nsfw', 'public', TRUE);
      UPDATE communities SET suspended_at = UTC_TIMESTAMP() WHERE id = 'c-suspended';
      UPDATE communities SET deleted_at = UTC_TIMESTAMP() WHERE id = 'c-deleted';
      INSERT INTO community_subscriptions (user_id, community_id) VALUES ('reader', 'c-pub');
      INSERT INTO community_moderators (community_id, user_id, assigned_by) VALUES ('c-member', 'reader', 'owner');
      INSERT INTO community_bans (id, community_id, user_id, reason, created_by, expires_at) VALUES
        ('ban-active', 'c-banned', 'reader', 'Spam', 'owner', NULL),
        ('ban-expired', 'c-expired-ban', 'reader', 'Spam', 'owner', UTC_TIMESTAMP() - INTERVAL 1 DAY);
      INSERT INTO community_mutes (user_id, community_id) VALUES ('reader', 'c-muted');
      INSERT INTO user_follows (follower_id, followee_id) VALUES
        ('reader', 'friend'), ('reader', 'blocker'), ('reader', 'blocked'), ('reader', 'gone');
      INSERT INTO user_blocks (blocker_id, blocked_id) VALUES
        ('blocker', 'reader'), ('reader', 'blocked');
      UPDATE users SET deleted_at = UTC_TIMESTAMP() WHERE id = 'gone';`);
    await connection.query(
      `INSERT INTO posts (id, title, content, author_id, community_id, created_at, score, hot_rank, rising_rank) VALUES ?`,
      [
        IDS.map((id, i) => {
          const r = ranks(i);
          return [
            id,
            id,
            'Body',
            POSTS[id].author,
            POSTS[id].community,
            new Date(Date.now() - r.minutes * 60_000)
              .toISOString()
              .slice(0, 19)
              .replace('T', ' '),
            r.score,
            r.hot,
            r.rising,
          ];
        }),
      ],
    );
    await connection.query(`
      UPDATE posts SET removed_at = UTC_TIMESTAMP() WHERE id = 'p-friend-removed';
      UPDATE posts SET spoiler_set_by = 'author' WHERE id = 'p-friend-spoiler';
      INSERT INTO hidden_posts (user_id, post_id) VALUES ('reader', 'p-friend-hidden');`);

    pool = createPool({ ...credentials, database, connectionLimit: 4 });
    posts = new PostsService(
      pool,
      new NotificationsService(pool),
      accepting,
      new CommunityModerationLogService(pool),
    );
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await connection?.query(`DROP DATABASE IF EXISTS ${database}`);
    await connection?.end();
  });

  describe('which posts', () => {
    it('without source is the subscriptions feed, unchanged', async () => {
      const page = await posts.findFeed({ limit: 100 }, 'reader');
      expect(page.items.map((item) => item.id)).toEqual(
        ordered(expected('subscriptions'), 'new'),
      );
      expect(page.total).toBe(expected('subscriptions').length);
      expect(await ids('subscriptions')).toEqual(
        page.items.map((item) => item.id),
      );
    });

    it("source=following lists the followed accounts' posts in any readable community", async () => {
      expect([...(await ids('following'))].sort()).toEqual(
        [...expected('following')].sort(),
      );
    });

    it('never reveals a private community the reader is not a member of', async () => {
      for (const source of ['following', 'all'] as const) {
        expect(await ids(source)).not.toContain('p-friend-private');
      }
      // Membership by moderation is enough, as everywhere else.
      expect(await ids('following')).toContain('p-friend-member');
    });

    it('leaves out suspended, deleted, banned, muted and nsfw communities', async () => {
      const following = await ids('following');
      for (const id of [
        'p-friend-suspended',
        'p-friend-deleted',
        'p-friend-banned',
        'p-friend-muted',
        'p-friend-nsfw',
      ]) {
        expect(following).not.toContain(id);
      }
      expect(following).toContain('p-friend-expired-ban');
    });

    it('lists nsfw communities once the reader opts in', async () => {
      await connection.query(
        "INSERT INTO user_preferences (user_id, show_nsfw) VALUES ('reader', TRUE)",
      );
      try {
        expect(await ids('following')).toContain('p-friend-nsfw');
      } finally {
        await connection.query(
          "DELETE FROM user_preferences WHERE user_id = 'reader'",
        );
      }
    });

    it('leaves out removed and hidden posts, and shows labels as labels', async () => {
      const page = await posts.findFeed(
        { source: 'following', limit: 100 },
        'reader',
      );
      const listed = page.items.map((item) => item.id);
      expect(listed).not.toContain('p-friend-removed');
      expect(listed).not.toContain('p-friend-hidden');
      expect(
        page.items.find((item) => item.id === 'p-friend-spoiler'),
      ).toMatchObject({ spoiler: true });
    });

    it('leaves out blocks in either direction and deleted accounts', async () => {
      for (const source of ['following', 'all'] as const) {
        const listed = await ids(source);
        for (const id of ['p-blocker', 'p-blocked', 'p-gone']) {
          expect(listed).not.toContain(id);
        }
      }
    });

    it('a deleted post is gone, as on every listing', async () => {
      await connection.query(
        "INSERT INTO posts (id, title, content, author_id, community_id) VALUES ('p-transient', 't', 'b', 'friend', 'c-other')",
      );
      expect(await ids('following')).toContain('p-transient');
      await connection.query("DELETE FROM posts WHERE id = 'p-transient'");
      expect(await ids('following')).not.toContain('p-transient');
    });

    it('an unfollow takes the account out on the next request', async () => {
      await connection.query(
        "DELETE FROM user_follows WHERE follower_id = 'reader' AND followee_id = 'friend'",
      );
      try {
        expect(await ids('following')).toEqual([]);
      } finally {
        await connection.query(
          "INSERT INTO user_follows (follower_id, followee_id) VALUES ('reader', 'friend')",
        );
      }
    });
  });

  describe('source=all', () => {
    it('is the union, a post in both branches once', async () => {
      const page = await posts.findFeed(
        { source: 'all', limit: 100 },
        'reader',
      );
      const listed = page.items.map((item) => item.id);
      expect(new Set(listed).size).toBe(listed.length);
      expect(listed.filter((id) => id === 'p-friend-pub')).toHaveLength(1);
      expect([...listed].sort()).toEqual([...expected('all')].sort());
      expect(page.total).toBe(expected('all').length);
    });
  });

  describe('sorts and paging', () => {
    it.each(
      (['following', 'all'] as const).flatMap((source) =>
        (['new', 'hot', 'top', 'rising'] as const).map(
          (sort) => [source, sort] as const,
        ),
      ),
    )('source=%s&sort=%s is in the stored order', async (source, sort) => {
      expect(await ids(source, sort)).toEqual(ordered(expected(source), sort));
    });

    // Pages of 2 put p-friend-pub and its neighbours on page boundaries; every
    // page cuts each branch to offset + limit and still agrees with the
    // whole listing.
    it.each(['new', 'hot', 'top', 'rising'] as const)(
      'source=all&sort=%s pages through every post exactly once',
      async (sort) => {
        const all = ordered(expected('all'), sort);
        const seen: string[] = [];
        for (let page = 1; page <= Math.ceil(all.length / 2) + 1; page += 1) {
          const result = await posts.findFeed(
            { source: 'all', sort, page, limit: 2 },
            'reader',
          );
          expect(result.total).toBe(all.length);
          seen.push(...result.items.map((item) => item.id));
        }
        expect(seen).toEqual(all);
      },
    );
  });

  describe('plans', () => {
    beforeAll(async () => {
      // Many posts by authors the reader does not follow, and a long history
      // by the one they do, so the plans choose their indexes for the real
      // reason.
      await connection.query(
        'INSERT INTO users (id, username, email, password_hash) VALUES ?',
        [
          Array.from({ length: 200 }, (_, i) => [
            `bulk-${i}`,
            `bulk_${i}`,
            `bulk${i}@example.test`,
            'x',
          ]),
        ],
      );
      await connection.query(
        'INSERT INTO posts (id, title, content, author_id, community_id, created_at, score, hot_rank, rising_rank) VALUES ?',
        [
          Array.from({ length: 6000 }, (_, i) => [
            `seed-${i}`,
            `Seed ${i}`,
            'Body',
            i % 50 === 0 ? 'friend' : `bulk-${i % 200}`,
            i % 3 === 0 ? 'c-pub' : 'c-other',
            new Date(Date.parse('2026-01-01T00:00:00Z') + i * 600_000)
              .toISOString()
              .slice(0, 19)
              .replace('T', ' '),
            i % 97,
            (i * 7) % 1000,
            (i * 13) % 1000,
          ]),
        ],
      );
      await connection.query(
        'ANALYZE TABLE posts, user_follows, community_subscriptions, community_bans',
      );
    }, 120_000);

    const explain = async (source: FeedSource, sort: PostListSort) => {
      const { list } = postListingStatements(
        feedScopes(source, 'reader'),
        sort,
        sort === 'top' ? 'all' : undefined,
        'reader',
        20,
        0,
      );
      return rows(`EXPLAIN ${list.sql}`, list.values);
    };

    it.each(['new', 'hot', 'top', 'rising'] as const)(
      "source=following&sort=%s reads the followed authors' posts by idx_posts_author_created",
      async (sort) => {
        const plan = await explain('following', sort);
        const read = plan.filter((row) => row.table === 'posts');
        expect(read).toHaveLength(1);
        expect(read[0]).toMatchObject({ key: 'idx_posts_author_created' });
        expect(read[0].type).not.toBe('ALL');
        const follows = plan.find((row) => row.table === 'user_follows');
        expect(follows?.type).not.toBe('ALL');
      },
    );

    it.each(['new', 'hot', 'top', 'rising'] as const)(
      'source=all&sort=%s reads each branch through an index and joins the page by primary key',
      async (sort) => {
        const plan = await explain('all', sort);
        const reads = plan.filter((row) => row.table === 'posts');
        // Both branches and the page join.
        expect(reads).toHaveLength(3);
        for (const row of reads) {
          expect(row.type).not.toBe('ALL');
          expect(row.key).not.toBeNull();
        }
        expect(reads.map((row) => String(row.key))).toContain(
          'idx_posts_author_created',
        );
        expect(reads.find((row) => row.type === 'eq_ref')?.key).toBe('PRIMARY');
      },
    );
  });
});
