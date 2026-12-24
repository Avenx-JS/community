import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AuthRateLimitService } from '../src/auth/auth-rate-limit.service';
import { AuthService, MYSQL_POOL } from '../src/auth/auth.service';
import { SafeApiExceptionFilter } from '../src/common/safe-api-exception.filter';
import { MAX_REMOVAL_REASONS_PER_COMMUNITY } from '../src/communities/dto/community-removal-reason.dto';

interface ReasonRow {
  id: string;
  community_id: string;
  title: string;
  message: string;
  rule_index: number | null;
  position: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

describe('Community removal reasons (e2e)', () => {
  let app: INestApplication<App>;
  let users: Map<string, { username: string; deleted: boolean }>;
  let moderators: Set<string>;
  let reasons: ReasonRow[];
  let rulesByCommunity: Map<string, number[]>;
  let log: Array<{
    community_id: unknown;
    action: unknown;
    target_id: unknown;
    metadata: unknown;
  }>;
  let clock: number;

  const communities = [
    {
      id: 'c-a',
      name: 'a-community',
      creator_id: 'u-creator',
      visibility: 'public',
    },
    {
      id: 'c-b',
      name: 'b-community',
      creator_id: 'u-other-creator',
      visibility: 'public',
    },
  ];
  const key = (community: string, user: string) => `${community}:${user}`;

  beforeEach(async () => {
    users = new Map(
      [
        ['u-creator', 'creator'],
        ['u-mod', 'a_moderator'],
        ['u-member', 'member'],
        ['u-other-creator', 'other_creator'],
      ].map(([id, username]) => [id, { username, deleted: false }]),
    );
    moderators = new Set([key('c-a', 'u-mod')]);
    reasons = [];
    rulesByCommunity = new Map([['c-a', [1, 2]]]);
    log = [];
    clock = Date.UTC(2026, 11, 1, 12);

    let snapshot: string | null = null;
    const save = () => JSON.stringify({ reasons, log });
    const restore = (state: string) => {
      const parsed = JSON.parse(state) as {
        reasons: ReasonRow[];
        log: typeof log;
      };
      reasons = parsed.reasons;
      log = parsed.log;
    };

    const usernameOf = (id: string | null) => {
      if (!id) return null;
      const user = users.get(id);
      return user && !user.deleted ? user.username : null;
    };

    const execute = (sql: string, values: unknown[] = []): unknown => {
      const flat = sql.replace(/\s+/g, ' ').trim();

      if (flat.startsWith('SELECT c.id, c.name, c.creator_id, c.visibility')) {
        const [actorA, , name] = values as [
          string | null,
          string | null,
          string,
        ];
        const community = communities.find((row) => row.name === name);
        if (!community) return [];
        const canModerate =
          actorA !== null &&
          (community.creator_id === actorA ||
            moderators.has(key(community.id, actorA)));
        return [{ ...community, can_moderate: canModerate ? 1 : 0 }];
      }

      if (flat.includes('COUNT(*) AS active_count')) {
        const communityId = values[0] as string;
        const active = reasons.filter(
          (r) => r.community_id === communityId && r.deleted_at === null,
        );
        const maxPos =
          active.length === 0
            ? null
            : Math.max(...active.map((r) => r.position));
        return [{ active_count: active.length, max_pos: maxPos }];
      }

      if (flat.includes('FROM community_rule_documents d')) {
        const [communityId, , ruleIndex] = values as [string, string, number];
        const rules = rulesByCommunity.get(communityId) ?? [];
        return rules.includes(ruleIndex) ? [{ position: ruleIndex }] : [];
      }

      if (flat.startsWith('INSERT INTO community_removal_reasons')) {
        const [id, community_id, title, message, rule_index, position] =
          values as [string, string, string, string, number | null, number];
        clock += 1000;
        reasons.push({
          id,
          community_id,
          title,
          message,
          rule_index,
          position,
          created_at: clock,
          updated_at: clock,
          deleted_at: null,
        });
        return { affectedRows: 1 };
      }

      if (flat.startsWith('SELECT id FROM community_removal_reasons')) {
        const communityId = values[0] as string;
        return reasons
          .filter(
            (r) => r.community_id === communityId && r.deleted_at === null,
          )
          .map((r) => ({ id: r.id }));
      }

      if (
        flat.includes('FROM community_removal_reasons') &&
        flat.includes(
          'WHERE id = ? AND community_id = ? AND deleted_at IS NULL',
        )
      ) {
        const [id, communityId] = values as [string, string];
        const found = reasons.find(
          (r) =>
            r.id === id &&
            r.community_id === communityId &&
            r.deleted_at === null,
        );
        return found
          ? [
              {
                ...found,
                created_at: new Date(found.created_at),
                updated_at: new Date(found.updated_at),
              },
            ]
          : [];
      }

      if (
        flat.includes('FROM community_removal_reasons') &&
        flat.includes('WHERE id = ? LIMIT 1')
      ) {
        const id = values[0] as string;
        const found = reasons.find((r) => r.id === id);
        return found
          ? [
              {
                ...found,
                created_at: new Date(found.created_at),
                updated_at: new Date(found.updated_at),
              },
            ]
          : [];
      }

      if (flat.includes('FROM community_removal_reasons')) {
        const communityId = values[0] as string;
        return reasons
          .filter(
            (r) => r.community_id === communityId && r.deleted_at === null,
          )
          .sort(
            (a, b) =>
              a.position - b.position ||
              a.created_at - b.created_at ||
              a.id.localeCompare(b.id),
          )
          .map((r) => ({
            ...r,
            created_at: new Date(r.created_at),
            updated_at: new Date(r.updated_at),
          }));
      }

      if (
        flat.startsWith(
          'UPDATE community_removal_reasons SET title = ?, message = ?, rule_index = ?',
        )
      ) {
        const [title, message, rule_index, id] = values as [
          string,
          string,
          number | null,
          string,
        ];
        const found = reasons.find((r) => r.id === id && r.deleted_at === null);
        if (found) {
          clock += 1000;
          found.title = title;
          found.message = message;
          found.rule_index = rule_index;
          found.updated_at = clock;
          return { affectedRows: 1 };
        }
        return { affectedRows: 0 };
      }

      if (
        flat.startsWith('UPDATE community_removal_reasons SET position = ?')
      ) {
        const [position, id] = values as [number, string];
        const found = reasons.find((r) => r.id === id && r.deleted_at === null);
        if (found) {
          clock += 1000;
          found.position = position;
          found.updated_at = clock;
          return { affectedRows: 1 };
        }
        return { affectedRows: 0 };
      }

      if (
        flat.startsWith(
          'UPDATE community_removal_reasons SET deleted_at = UTC_TIMESTAMP()',
        )
      ) {
        const id = values[0] as string;
        const found = reasons.find((r) => r.id === id && r.deleted_at === null);
        if (found) {
          found.deleted_at = clock + 1000;
          return { affectedRows: 1 };
        }
        return { affectedRows: 0 };
      }

      if (flat.startsWith('SELECT username FROM users WHERE id = ?')) {
        const name = usernameOf(values[0] as string);
        return name ? [{ username: name }] : [];
      }

      if (flat.startsWith('INSERT INTO community_moderation_actions')) {
        log.push({
          community_id: values[1],
          action: values[4],
          target_id: values[6],
          metadata: values[7],
        });
        return { affectedRows: 1 };
      }

      throw new Error(`Unexpected SQL: ${flat}`);
    };

    const run = (sql: string, values?: unknown[]) => {
      try {
        return Promise.resolve([execute(sql, values), []]);
      } catch (error) {
        return Promise.reject(
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    };

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MYSQL_POOL)
      .useValue({
        execute: run,
        getConnection: () =>
          Promise.resolve({
            beginTransaction: () => {
              snapshot = save();
              return Promise.resolve();
            },
            commit: () => {
              snapshot = null;
              return Promise.resolve();
            },
            rollback: () => {
              if (snapshot) restore(snapshot);
              return Promise.resolve();
            },
            release: () => undefined,
            execute: run,
          }),
      })
      .overrideProvider(AuthRateLimitService)
      .useValue({ enforceApiRequest: () => Promise.resolve(null) })
      .overrideProvider(AuthService)
      .useValue({
        validateAccessTokenState: (token: string) => {
          const id = `u-${token.replace(/-token$/, '')}`;
          return Promise.resolve(
            users.has(id)
              ? { kind: 'valid', emailVerified: true, userId: id }
              : { kind: 'invalid' },
          );
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalFilters(new SafeApiExceptionFilter(app.get(HttpAdapterHost)));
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
    await app.close();
  });

  it('creates, lists, updates, reorders, and soft-deletes removal reasons', async () => {
    const r1 = await request(app.getHttpServer())
      .post('/communities/a-community/removal-reasons')
      .set('Authorization', 'Bearer mod-token')
      .send({
        title: '  Spam  ',
        message: '  Do not post spam.  ',
        rule_index: 1,
      })
      .expect(201);
    expect(r1.body).toMatchObject({
      title: 'Spam',
      message: 'Do not post spam.',
      rule_index: 1,
      position: 0,
    });

    const r2 = await request(app.getHttpServer())
      .post('/communities/a-community/removal-reasons')
      .set('Authorization', 'Bearer creator-token')
      .send({
        title: 'Off-topic',
        message: 'Keep posts on topic.',
      })
      .expect(201);

    const r1Id = (r1.body as { id: string }).id;
    const r2Id = (r2.body as { id: string }).id;

    const reordered = (
      await request(app.getHttpServer())
        .put('/communities/a-community/removal-reasons/order')
        .set('Authorization', 'Bearer mod-token')
        .send({ ids: [r2Id, r1Id] })
        .expect(200)
    ).body as { items: Array<{ id: string }> };
    expect(reordered.items.map((item) => item.id)).toEqual([r2Id, r1Id]);

    const updated = await request(app.getHttpServer())
      .patch(`/communities/a-community/removal-reasons/${r1Id}`)
      .set('Authorization', 'Bearer mod-token')
      .send({ title: 'No Spam', rule_index: null })
      .expect(200);
    expect(updated.body).toMatchObject({
      id: r1Id,
      title: 'No Spam',
      rule_index: null,
    });

    await request(app.getHttpServer())
      .delete(`/communities/a-community/removal-reasons/${r1Id}`)
      .set('Authorization', 'Bearer mod-token')
      .expect(204);

    const listAfter = (
      await request(app.getHttpServer())
        .get('/communities/a-community/removal-reasons')
        .set('Authorization', 'Bearer mod-token')
        .expect(200)
    ).body as { items: Array<{ id: string }> };
    expect(listAfter.items.map((item) => item.id)).toEqual([r2Id]);

    expect(log.map((entry) => entry.action)).toEqual([
      'removal_reason_created',
      'removal_reason_created',
      'removal_reasons_reordered',
      'removal_reason_updated',
      'removal_reason_deleted',
    ]);
  });

  it('returns 401, 404-before-403, 400, 404, and 409 error responses', async () => {
    // 401 unauthenticated
    await request(app.getHttpServer())
      .get('/communities/a-community/removal-reasons')
      .expect(401);

    // 404 unknown community before 403 non-moderator
    await request(app.getHttpServer())
      .get('/communities/missing-community/removal-reasons')
      .set('Authorization', 'Bearer member-token')
      .expect(404);

    // 403 non-moderator on all routes
    await request(app.getHttpServer())
      .get('/communities/a-community/removal-reasons')
      .set('Authorization', 'Bearer member-token')
      .expect(403);
    await request(app.getHttpServer())
      .post('/communities/a-community/removal-reasons')
      .set('Authorization', 'Bearer member-token')
      .send({ title: 'T', message: 'M' })
      .expect(403);
    await request(app.getHttpServer())
      .patch('/communities/a-community/removal-reasons/r1')
      .set('Authorization', 'Bearer member-token')
      .send({ title: 'T2' })
      .expect(403);
    await request(app.getHttpServer())
      .delete('/communities/a-community/removal-reasons/r1')
      .set('Authorization', 'Bearer member-token')
      .expect(403);
    await request(app.getHttpServer())
      .put('/communities/a-community/removal-reasons/order')
      .set('Authorization', 'Bearer member-token')
      .send({ ids: ['r1'] })
      .expect(403);

    // 400 validation errors: control chars in title, unknown rule_index, empty patch, bad reorder
    await request(app.getHttpServer())
      .post('/communities/a-community/removal-reasons')
      .set('Authorization', 'Bearer mod-token')
      .send({ title: 'Bad\nTitle', message: 'M' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/communities/a-community/removal-reasons')
      .set('Authorization', 'Bearer mod-token')
      .send({ title: 'Rule 99', message: 'M', rule_index: 99 })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/communities/a-community/removal-reasons/r1')
      .set('Authorization', 'Bearer mod-token')
      .send({})
      .expect(400);

    // 404 unknown reason
    await request(app.getHttpServer())
      .patch('/communities/a-community/removal-reasons/missing-reason')
      .set('Authorization', 'Bearer mod-token')
      .send({ title: 'Updated' })
      .expect(404);
    await request(app.getHttpServer())
      .delete('/communities/a-community/removal-reasons/missing-reason')
      .set('Authorization', 'Bearer mod-token')
      .expect(404);

    // 409 at MAX_REMOVAL_REASONS_PER_COMMUNITY
    for (let i = 0; i < MAX_REMOVAL_REASONS_PER_COMMUNITY; i += 1) {
      reasons.push({
        id: `r-${i}`,
        community_id: 'c-a',
        title: `Reason ${i}`,
        message: 'Msg',
        rule_index: null,
        position: i,
        created_at: clock,
        updated_at: clock,
        deleted_at: null,
      });
    }
    await request(app.getHttpServer())
      .post('/communities/a-community/removal-reasons')
      .set('Authorization', 'Bearer mod-token')
      .send({ title: 'One too many', message: 'M' })
      .expect(409);

    // 400 incomplete reorder list
    await request(app.getHttpServer())
      .put('/communities/a-community/removal-reasons/order')
      .set('Authorization', 'Bearer mod-token')
      .send({ ids: ['r-0'] })
      .expect(400);
  });
});
