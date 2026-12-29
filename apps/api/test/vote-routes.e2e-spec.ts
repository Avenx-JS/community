import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AuthRateLimitService } from '../src/auth/auth-rate-limit.service';
import { AuthService, MYSQL_POOL } from '../src/auth/auth.service';
import {
  createRulesStore,
  type RulesStore,
} from './fakes/community-rules-store';

interface StoredVote {
  id: string;
  user_id: string;
  target_type: 'post' | 'comment';
  target_id: string;
  value: -1 | 1;
  created_at: Date;
}

type Target = 'posts' | 'comments';

// PUT, DELETE and GET /posts/:id/vote and /comments/:id/vote. A stubbed
// MYSQL_POOL in the style of votes.e2e-spec.ts (left unchanged), extended
// with the withdrawal, the caller's-own-vote read and the non-locking target
// lookup. Connections are counted so every path is shown to release.
describe('Vote routes on posts and comments (e2e)', () => {
  let app: INestApplication<App>;
  let votes: Map<string, StoredVote>;
  let queryCalls: Array<{ sql: string; values: unknown[] }>;
  let acquired: number;
  let released: number;
  let rules: RulesStore;
  let deletedCommunities: Set<string>;
  let privateCommunities: Set<string>;
  // "community:user" pairs that belong to a private community.
  let members: Set<string>;
  // "blocker:blocked" pairs, read by the block lookup.
  let blocks: Set<string>;
  // "community:user" pairs with a permanent ban.
  let bans: Set<string>;

  const tokens: Record<string, string> = {
    'user-1-token': 'user-1',
    'user-2-token': 'user-2',
    'author-token': 'author-1',
  };

  beforeEach(async () => {
    votes = new Map();
    queryCalls = [];
    acquired = 0;
    released = 0;
    deletedCommunities = new Set();
    privateCommunities = new Set();
    members = new Set();
    blocks = new Set();
    bans = new Set();
    rules = createRulesStore({
      'community-1': { name: 'general', creator_id: 'creator-1' },
      'community-2': { name: 'orchards', creator_id: 'creator-2' },
    });
    // comment-1 is on a post in community-2: its community is reached
    // through comments → posts.
    const targets = {
      post: new Map([['post-1', 'community-1']]),
      comment: new Map([['comment-1', 'community-2']]),
    };
    const countOf = (targetType: string, targetId: string, value: 1 | -1) =>
      [...votes.values()].filter(
        (vote) =>
          vote.target_type === targetType &&
          vote.target_id === targetId &&
          vote.value === value,
      ).length;

    const execute = (sql: string, values: unknown[]) => {
      queryCalls.push({ sql, values });
      const ruleAnswer = rules.handle(sql, values);
      if (ruleAnswer) {
        return ruleAnswer;
      }
      if (
        sql.startsWith(
          'SELECT id, community_id, author_id, removed_at IS NOT NULL AS removed FROM posts',
        ) ||
        sql.startsWith('SELECT comments.id, posts.community_id')
      ) {
        const [targetId, viewerId] = values as [string, string | undefined];
        const targetType = sql.includes('FROM posts WHERE')
          ? 'post'
          : 'comment';
        const communityId = targets[targetType].get(targetId);
        const hidden =
          communityId !== undefined &&
          sql.includes('deleted_at IS NULL') &&
          deletedCommunities.has(communityId);
        const isPrivate =
          communityId !== undefined && privateCommunities.has(communityId);
        const isMember =
          communityId !== undefined &&
          viewerId !== undefined &&
          members.has(`${communityId}:${viewerId}`);
        const hasAllowedOwnVote =
          viewerId !== undefined &&
          sql.includes('FROM votes own_vote') &&
          votes.has(`${viewerId}:${targetType}:${targetId}`);
        const unreadablePrivate =
          isPrivate &&
          sql.includes("communities.visibility <> 'private'") &&
          !isMember &&
          !hasAllowedOwnVote;
        return Promise.resolve([
          communityId && !hidden && !unreadablePrivate
            ? [
                {
                  id: targetId,
                  community_id: communityId,
                  author_id: 'author-1',
                },
              ]
            : [],
          [],
        ]);
      }
      if (sql.startsWith('INSERT INTO votes')) {
        const [id, userId, targetType, targetId, value] = values as [
          string,
          string,
          StoredVote['target_type'],
          string,
          StoredVote['value'],
        ];
        const key = `${userId}:${targetType}:${targetId}`;
        const current = votes.get(key);
        votes.set(key, {
          id: current?.id ?? id,
          user_id: userId,
          target_type: targetType,
          target_id: targetId,
          value,
          created_at: current?.created_at ?? new Date('2026-10-22T08:00:00Z'),
        });
        return Promise.resolve([{ affectedRows: 1 }, []]);
      }
      if (sql.startsWith('DELETE FROM votes')) {
        const [userId, targetType, targetId] = values as string[];
        const existed = votes.delete(`${userId}:${targetType}:${targetId}`);
        return Promise.resolve([{ affectedRows: existed ? 1 : 0 }, []]);
      }
      if (sql.startsWith('SELECT id, user_id, target_type')) {
        const [userId, targetType, targetId] = values as string[];
        const stored = votes.get(`${userId}:${targetType}:${targetId}`);
        return Promise.resolve([stored ? [stored] : [], []]);
      }
      if (sql.startsWith('SELECT value FROM votes')) {
        const [userId, targetType, targetId] = values as string[];
        const stored = votes.get(`${userId}:${targetType}:${targetId}`);
        return Promise.resolve([stored ? [{ value: stored.value }] : [], []]);
      }
      if (sql.startsWith('SELECT SUM(value = 1) AS upvotes')) {
        const [targetType, targetId] = values as string[];
        return Promise.resolve([
          [
            {
              upvotes: countOf(targetType, targetId, 1),
              downvotes: countOf(targetType, targetId, -1),
            },
          ],
          [],
        ]);
      }
      if (sql.includes('FROM user_blocks')) {
        const [a, b] = values as string[];
        const blocked = blocks.has(`${a}:${b}`) || blocks.has(`${b}:${a}`);
        return Promise.resolve([[{ blocked: blocked ? 1 : 0 }], []]);
      }
      // The ban lookup (CommunityBanPolicyService): no ban here.
      // ACTIVE_COMMUNITY_BAN_STATE_SQL, bound to (community, user).
      if (sql.includes('FROM community_bans')) {
        const [community, user] = values as string[];
        return Promise.resolve([
          bans.has(`${community}:${user}`)
            ? [
                {
                  community_name: rules.communities.get(community)?.name,
                  expires_at: null,
                },
              ]
            : [],
          [],
        ]);
      }
      // The ranking recompute (migration 034).
      if (/^UPDATE (posts|comments) SET\s+upvotes/.test(sql)) {
        return Promise.resolve([{ affectedRows: 1 }, []]);
      }
      return Promise.reject(new Error(`Unexpected SQL query: ${sql}`));
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MYSQL_POOL)
      .useValue({
        execute,
        getConnection: () => {
          acquired += 1;
          return Promise.resolve({
            execute,
            beginTransaction: () => Promise.resolve(),
            commit: () => Promise.resolve(),
            rollback: () => Promise.resolve(),
            release: () => {
              released += 1;
            },
          });
        },
      })
      .overrideProvider(AuthRateLimitService)
      .useValue({ enforceApiRequest: () => Promise.resolve(null) })
      .overrideProvider(AuthService)
      .useValue({
        validateAccessTokenState: (token: string) =>
          Promise.resolve(
            token in tokens
              ? { kind: 'valid', emailVerified: true, userId: tokens[token] }
              : { kind: 'invalid' },
          ),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    expect(released).toBe(acquired);
    await app.close();
  });

  const as = (token?: string) => {
    const authed = (call: request.Test) =>
      token ? call.set('Authorization', `Bearer ${token}`) : call;
    const server = () => request(app.getHttpServer());
    return {
      put: (path: string, body: object) =>
        authed(server().put(path)).send(body),
      delete: (path: string) => authed(server().delete(path)),
      get: (path: string) => authed(server().get(path)),
      post: (path: string, body: object) =>
        authed(server().post(path)).send(body),
    };
  };
  const user1 = as('user-1-token');
  const user2 = as('user-2-token');
  const stored = () => [...votes.values()];

  describe.each([
    ['posts', 'post-1', 'post', 'community-1', 'general', 'Post not found'],
    [
      'comments',
      'comment-1',
      'comment',
      'community-2',
      'orchards',
      'Comment not found',
    ],
  ] as const)(
    '/%s/:id/vote',
    (resource: Target, id, targetType, communityId, communityName, missing) => {
      const path = `/${resource}/${id}/vote`;

      describe('between blocked users', () => {
        const author = as('author-token');

        // Both directions, so neither side can work around the block, and
        // the same body either way: it must not say who blocked whom.
        it.each([
          ['the author blocked the voter', 'author-1:user-2'],
          ['the voter blocked the author', 'user-2:author-1'],
        ])('refuses a vote with the same 403 when %s', async (_name, pair) => {
          blocks.add(pair);
          const response = await user2.put(path, { value: 1 }).expect(403);
          // The reason and nothing else: no user, no direction.
          expect(response.body).toEqual({ reason: 'user_blocked' });
          expect(response.text).not.toMatch(
            /author-1|user-2|blocker|blocked_by/,
          );
          expect(stored()).toHaveLength(0);
        });

        it('gives byte-identical refusals in both directions', async () => {
          blocks.add('author-1:user-2');
          const one = (await user2.put(path, { value: 1 }).expect(403)).text;
          blocks.clear();
          blocks.add('user-2:author-1');
          const other = (await user2.put(path, { value: 1 }).expect(403)).text;
          expect(one).toBe(other);
        });

        it('still lets either side withdraw an existing vote', async () => {
          await user2.put(path, { value: 1 }).expect(200);
          blocks.add('author-1:user-2');
          await user2.delete(path).expect(200);
          expect(stored()).toHaveLength(0);
        });

        it('leaves a third user free to vote', async () => {
          blocks.add('author-1:user-2');
          await user1.put(path, { value: 1 }).expect(200);
        });

        it('lets the author vote on their own content', async () => {
          blocks.add('author-1:user-2');
          await author.put(path, { value: 1 }).expect(200);
        });

        it('checks after the 404, so an unknown target is still a 404', async () => {
          blocks.add('author-1:user-2');
          await user2
            .put(`/${resource}/no-such-${targetType}/vote`, { value: 1 })
            .expect(404);
        });
      });

      it('votes, changes, repeats, withdraws and re-votes with the score each time', async () => {
        const first = await user1.put(path, { value: 1 }).expect(200);
        expect(first.body).toEqual({
          id: expect.any(String) as unknown,
          user_id: 'user-1',
          target_type: targetType,
          target_id: id,
          value: 1,
          created_at: '2026-10-22T08:00:00.000Z',
          score: 1,
          upvotes: 1,
          downvotes: 0,
        });
        expect(stored()).toHaveLength(1);

        // Idempotent: the same PUT leaves one row and the same score.
        const again = await user1.put(path, { value: 1 }).expect(200);
        expect(again.body).toEqual(first.body);
        expect(stored()).toHaveLength(1);

        // Changing value updates the row in place.
        const flipped = await user1.put(path, { value: -1 }).expect(200);
        expect(flipped.body).toMatchObject({
          id: (first.body as { id: string }).id,
          value: -1,
          score: -1,
          upvotes: 0,
          downvotes: 1,
        });
        expect(stored()).toHaveLength(1);

        await user2.put(path, { value: 1 }).expect(200);
        await user1
          .get(path)
          .expect(200, { value: -1, score: 0, upvotes: 1, downvotes: 1 });

        const withdrawn = await user1.delete(path).expect(200);
        expect(withdrawn.body).toEqual({ score: 1, upvotes: 1, downvotes: 0 });
        expect(stored().map((vote) => vote.user_id)).toEqual(['user-2']);

        // Idempotent no-op: nothing to remove, the current score back.
        await user1
          .delete(path)
          .expect(200, { score: 1, upvotes: 1, downvotes: 0 });
        expect(stored()).toHaveLength(1);
        await user1
          .get(path)
          .expect(200, { value: null, score: 1, upvotes: 1, downvotes: 0 });

        const revote = await user1.put(path, { value: 1 }).expect(200);
        expect(revote.body).toMatchObject({
          value: 1,
          score: 2,
          upvotes: 2,
          downvotes: 0,
        });
      });

      it('never reveals another account’s vote', async () => {
        await user2.put(path, { value: -1 }).expect(200);
        await user1
          .get(path)
          .expect(200, { value: null, score: -1, upvotes: 0, downvotes: 1 });

        await user1.put(path, { value: 1 }).expect(200);
        await user1
          .get(path)
          .expect(200, { value: 1, score: 0, upvotes: 1, downvotes: 1 });
        await user2
          .get(path)
          .expect(200, { value: -1, score: 0, upvotes: 1, downvotes: 1 });

        const reads = queryCalls.filter(({ sql }) =>
          sql.startsWith('SELECT value FROM votes'),
        );
        expect(reads.map(({ values }) => values[0])).toEqual([
          'user-1',
          'user-1',
          'user-2',
        ]);
      });

      it('gates PUT on the community rules, and not DELETE', async () => {
        await user1.put(path, { value: 1 }).expect(200);
        rules.publish(communityId);

        const refused = await user1.put(path, { value: -1 }).expect(403);
        expect(refused.body).toEqual({
          reason: 'community_rules_not_accepted',
          community: communityName,
          current_version: 1,
        });
        expect(stored()[0].value).toBe(1);

        // Withdrawal removes participation: allowed without accepting.
        await user1
          .delete(path)
          .expect(200, { score: 0, upvotes: 0, downvotes: 0 });
        expect(stored()).toHaveLength(0);
        await user1
          .get(path)
          .expect(200, { value: null, score: 0, upvotes: 0, downvotes: 0 });
      });

      it.each([
        [{}, 'missing value'],
        [{ value: 0 }, 'value 0'],
        [{ value: 2 }, 'value 2'],
        [{ value: '1' }, 'a string'],
        [{ value: 1, target_type: 'post' }, 'an unknown property'],
        [{ value: 1, user_id: 'user-2' }, 'a user_id'],
      ] as [object, string][])(
        'answers %o (%s) with 400 and writes nothing',
        async (body) => {
          await user1.put(path, body).expect(400);
          expect(stored()).toHaveLength(0);
          expect(acquired).toBe(0);
        },
      );

      it('answers 401 without a token on every method', async () => {
        await as().put(path, { value: 1 }).expect(401);
        await as().delete(path).expect(401);
        await as().get(path).expect(401);
        expect(acquired).toBe(0);
      });

      it('answers 400 for a malformed id and 404 for an unknown one on every method', async () => {
        const malformed = `/${resource}/x%27%20OR%201%3D1/vote`;
        await user1.put(malformed, { value: 1 }).expect(400);
        await user1.delete(malformed).expect(400);
        await user1.get(malformed).expect(400);

        const unknown = `/${resource}/missing/vote`;
        for (const response of [
          await user1.put(unknown, { value: 1 }).expect(404),
          await user1.delete(unknown).expect(404),
          await user1.get(unknown).expect(404),
        ]) {
          expect((response.body as { message: string }).message).toBe(missing);
        }
      });

      it('answers 404 on every method once the community is deleted', async () => {
        await user1.put(path, { value: 1 }).expect(200);
        deletedCommunities.add(communityId);
        await user1.put(path, { value: -1 }).expect(404);
        await user1.delete(path).expect(404);
        await user1.get(path).expect(404);
        expect(stored()).toHaveLength(1);
      });

      it('locks the target for PUT and DELETE, and reads it without a lock for GET', async () => {
        await user1.put(path, { value: 1 }).expect(200);
        await user1.delete(path).expect(200);
        await user1.get(path).expect(200);
        const lookups = queryCalls.filter(({ sql }) =>
          /^SELECT (id, community_id, author_id, removed_at IS NOT NULL AS removed FROM posts|comments\.id, posts\.community_id)/.test(
            sql,
          ),
        );
        expect(lookups.map(({ sql }) => sql.includes('FOR UPDATE'))).toEqual([
          true,
          true,
          false,
        ]);
        // GET takes no transaction connection.
        expect(acquired).toBe(2);
      });

      describe('in a private community', () => {
        beforeEach(() => {
          privateCommunities.add(communityId);
          members.add(`${communityId}:user-1`);
        });

        it('returns 404 to a non-member with no vote on DELETE without leaking counts', async () => {
          await user1.put(path, { value: 1 }).expect(200);
          queryCalls = [];

          const outsider = await user2.delete(path).expect(404);
          const unknown = await user2
            .delete(`/${resource}/missing/vote`)
            .expect(404);
          expect(outsider.body).toEqual(unknown.body);
          expect(
            queryCalls.some(({ sql }) => sql.startsWith('DELETE FROM votes')),
          ).toBe(false);
          expect(
            queryCalls.some(({ sql }) =>
              sql.startsWith('SELECT SUM(value = 1) AS upvotes'),
            ),
          ).toBe(false);
          expect(stored()).toHaveLength(1);
        });

        it('lets a member withdraw idempotently', async () => {
          await user1.put(path, { value: 1 }).expect(200);
          await user1
            .delete(path)
            .expect(200, { score: 0, upvotes: 0, downvotes: 0 });
          await user1
            .delete(path)
            .expect(200, { score: 0, upvotes: 0, downvotes: 0 });
        });

        it('lets a former member withdraw their existing vote once, then returns 404', async () => {
          await user1.put(path, { value: 1 }).expect(200);
          members.delete(`${communityId}:user-1`);

          await user1
            .delete(path)
            .expect(200, { score: 0, upvotes: 0, downvotes: 0 });
          expect(stored()).toHaveLength(0);

          await user1.delete(path).expect(404);
        });

        it('still returns 404 to a former member with a vote once the community is deleted', async () => {
          await user1.put(path, { value: 1 }).expect(200);
          members.delete(`${communityId}:user-1`);
          deletedCommunities.add(communityId);

          await user1.delete(path).expect(404);
          expect(stored()).toHaveLength(1);
        });
      });
    },
  );

  // comment-1 is on a post in community-2 ("orchards"), so a vote on it is
  // gated on that community's ban, reached through comments -> posts.
  describe('for a user banned from the community', () => {
    it.each([
      ['/posts/post-1/vote', 'community-1', 'general'],
      ['/comments/comment-1/vote', 'community-2', 'orchards'],
    ])(
      'refuses PUT %s with the payload, writing nothing',
      async (path, communityId, name) => {
        bans.add(`${communityId}:user-1`);
        const refused = await user1.put(path, { value: 1 }).expect(403);
        expect(refused.body).toEqual({
          reason: 'community_banned',
          community: name,
        });
        expect(stored()).toHaveLength(0);
      },
    );

    it('gates a comment vote on the comment’s community, not another', async () => {
      bans.add('community-1:user-1');
      await user1.put('/comments/comment-1/vote', { value: 1 }).expect(200);
      await user1.put('/posts/post-1/vote', { value: 1 }).expect(403);
    });

    it('reports the ban before unaccepted rules', async () => {
      rules.publish('community-1');
      bans.add('community-1:user-1');
      const refused = await user1
        .put('/posts/post-1/vote', { value: 1 })
        .expect(403);
      expect(refused.body).toMatchObject({ reason: 'community_banned' });
    });

    it('lets a banned user withdraw a vote and read the score', async () => {
      await user1.put('/posts/post-1/vote', { value: 1 }).expect(200);
      bans.add('community-1:user-1');
      await user1.get('/posts/post-1/vote').expect(200);
      await user1.delete('/posts/post-1/vote').expect(200);
      expect(stored()).toHaveLength(0);
    });

    it('answers an unknown target with 404, not 403', async () => {
      bans.add('community-1:user-1');
      await user1.put('/posts/no-such-post/vote', { value: 1 }).expect(404);
    });

    it('lets them vote again once the ban is lifted', async () => {
      bans.add('community-1:user-1');
      await user1.put('/posts/post-1/vote', { value: 1 }).expect(403);
      bans.clear();
      await user1.put('/posts/post-1/vote', { value: 1 }).expect(200);
    });
  });

  it('resolves a comment vote’s community through its post for the rule gate', async () => {
    rules.publish('community-2');
    await user1.put('/comments/comment-1/vote', { value: 1 }).expect(403);
    await user1.put('/posts/post-1/vote', { value: 1 }).expect(200);
  });

  // Removed: votes are cast through the target's own route.
  it('no longer serves POST /votes', async () => {
    await user1
      .post('/votes', { target_type: 'post', target_id: 'post-1', value: 1 })
      .expect(404);
    expect(stored()).toEqual([]);
  });
});
