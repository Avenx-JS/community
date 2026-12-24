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

interface NoteRow {
  id: string;
  community_id: string;
  user_id: string;
  author_id: string | null;
  body: string;
  label: string;
  context_type: string | null;
  context_id: string | null;
  created_at: number;
  deleted_at: number | null;
}

describe('Community user notes (e2e)', () => {
  let app: INestApplication<App>;
  let users: Map<string, { username: string; deleted: boolean }>;
  let moderators: Set<string>;
  let notes: NoteRow[];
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
  const posts = new Map<string, string>([
    ['post-a1', 'c-a'],
    ['post-b1', 'c-b'],
  ]);
  const key = (community: string, user: string) => `${community}:${user}`;

  beforeEach(async () => {
    users = new Map(
      [
        ['u-creator', 'creator'],
        ['u-mod', 'a_moderator'],
        ['u-mod2', 'other_moderator'],
        ['u-member', 'member'],
        ['u-other-creator', 'other_creator'],
      ].map(([id, username]) => [id, { username, deleted: false }]),
    );
    moderators = new Set([key('c-a', 'u-mod'), key('c-a', 'u-mod2')]);
    notes = [];
    log = [];
    clock = Date.UTC(2026, 11, 1, 12);

    let snapshot: string | null = null;
    const save = () => JSON.stringify({ notes, log });
    const restore = (state: string) => {
      const parsed = JSON.parse(state) as {
        notes: NoteRow[];
        log: typeof log;
      };
      notes = parsed.notes;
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

      if (
        flat.startsWith('SELECT id, username FROM users WHERE username = ?')
      ) {
        const targetUsername = values[0] as string;
        for (const [id, user] of users.entries()) {
          if (user.username === targetUsername && !user.deleted) {
            return [{ id, username: user.username }];
          }
        }
        return [];
      }

      if (
        flat.startsWith(
          'SELECT id FROM posts WHERE id = ? AND community_id = ?',
        )
      ) {
        const [postId, communityId] = values as [string, string];
        return posts.get(postId) === communityId ? [{ id: postId }] : [];
      }

      if (flat.startsWith('INSERT INTO community_user_notes')) {
        const [
          id,
          community_id,
          user_id,
          author_id,
          body,
          label,
          context_type,
          context_id,
        ] = values as [
          string,
          string,
          string,
          string,
          string,
          string,
          string | null,
          string | null,
        ];
        clock += 1000;
        notes.push({
          id,
          community_id,
          user_id,
          author_id,
          body,
          label,
          context_type,
          context_id,
          created_at: clock,
          deleted_at: null,
        });
        return { affectedRows: 1 };
      }

      if (
        flat.startsWith('SELECT COUNT(*) AS total FROM community_user_notes')
      ) {
        const [communityId, userId] = values as [string, string];
        const total = notes.filter(
          (n) =>
            n.community_id === communityId &&
            n.user_id === userId &&
            n.deleted_at === null,
        ).length;
        return [{ total }];
      }

      if (
        flat.includes('FROM community_user_notes n') &&
        flat.includes('WHERE n.id = ?')
      ) {
        const id = values[0] as string;
        const found = notes.find((n) => n.id === id);
        return found
          ? [
              {
                ...found,
                username: usernameOf(found.user_id),
                author_username: usernameOf(found.author_id),
                created_at: new Date(found.created_at),
              },
            ]
          : [];
      }

      if (flat.includes('FROM community_user_notes n')) {
        const [communityId, userId, limitRaw, offsetRaw] = values as [
          string,
          string,
          number,
          number,
        ];
        const filtered = notes
          .filter(
            (n) =>
              n.community_id === communityId &&
              n.user_id === userId &&
              n.deleted_at === null,
          )
          .sort(
            (a, b) => b.created_at - a.created_at || b.id.localeCompare(a.id),
          );
        return filtered.slice(offsetRaw, offsetRaw + limitRaw).map((n) => ({
          ...n,
          username: usernameOf(n.user_id),
          author_username: usernameOf(n.author_id),
          created_at: new Date(n.created_at),
        }));
      }

      if (flat.startsWith('SELECT id FROM community_user_notes WHERE id = ?')) {
        const [id, communityId, userId] = values as [string, string, string];
        const found = notes.find(
          (n) =>
            n.id === id &&
            n.community_id === communityId &&
            n.user_id === userId &&
            n.deleted_at === null,
        );
        return found ? [{ id: found.id }] : [];
      }

      if (
        flat.startsWith(
          'UPDATE community_user_notes SET deleted_at = UTC_TIMESTAMP()',
        )
      ) {
        const id = values[0] as string;
        const found = notes.find((n) => n.id === id && n.deleted_at === null);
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

  it('creates, lists newest first, isolates per community, and soft-deletes notes', async () => {
    const first = await request(app.getHttpServer())
      .post('/communities/a-community/users/member/notes')
      .set('Authorization', 'Bearer mod-token')
      .send({
        body: '  First warning  ',
        label: 'warning',
        context_type: 'post',
        context_id: 'post-a1',
      })
      .expect(201);

    expect(first.body).toMatchObject({
      username: 'member',
      author_username: 'a_moderator',
      body: 'First warning',
      label: 'warning',
      context_type: 'post',
      context_id: 'post-a1',
    });

    const second = await request(app.getHttpServer())
      .post('/communities/a-community/users/member/notes')
      .set('Authorization', 'Bearer creator-token')
      .send({ body: 'Good follow-up', label: 'good_contributor' })
      .expect(201);

    const listA = (
      await request(app.getHttpServer())
        .get('/communities/a-community/users/member/notes')
        .set('Authorization', 'Bearer mod2-token')
        .expect(200)
    ).body as { total: number; items: Array<{ id: string }> };
    expect(listA.total).toBe(2);
    expect(listA.items.map((item) => item.id)).toEqual([
      (second.body as { id: string }).id,
      (first.body as { id: string }).id,
    ]);

    // Community B moderator sees 0 notes for the same user.
    const listB = (
      await request(app.getHttpServer())
        .get('/communities/b-community/users/member/notes')
        .set('Authorization', 'Bearer other-creator-token')
        .expect(200)
    ).body as { total: number };
    expect(listB.total).toBe(0);

    // Any moderator in Community A can delete a note.
    await request(app.getHttpServer())
      .delete(
        `/communities/a-community/users/member/notes/${(first.body as { id: string }).id}`,
      )
      .set('Authorization', 'Bearer mod2-token')
      .expect(204);

    const afterDelete = (
      await request(app.getHttpServer())
        .get('/communities/a-community/users/member/notes')
        .set('Authorization', 'Bearer mod-token')
        .expect(200)
    ).body as { total: number };
    expect(afterDelete.total).toBe(1);
    expect(log.map((entry) => entry.action)).toEqual([
      'user_note_added',
      'user_note_added',
      'user_note_deleted',
    ]);
  });

  it('returns 401, 404-before-403, 400, and 404 error responses', async () => {
    // 401 unauthenticated
    await request(app.getHttpServer())
      .get('/communities/a-community/users/member/notes')
      .expect(401);

    // 404 unknown community before 403 non-moderator
    await request(app.getHttpServer())
      .get('/communities/missing-community/users/member/notes')
      .set('Authorization', 'Bearer member-token')
      .expect(404);

    // 403 subject user or non-moderator cannot read/write/delete
    await request(app.getHttpServer())
      .get('/communities/a-community/users/member/notes')
      .set('Authorization', 'Bearer member-token')
      .expect(403);
    await request(app.getHttpServer())
      .post('/communities/a-community/users/member/notes')
      .set('Authorization', 'Bearer member-token')
      .send({ body: 'Self note' })
      .expect(403);
    await request(app.getHttpServer())
      .delete('/communities/a-community/users/member/notes/note-1')
      .set('Authorization', 'Bearer member-token')
      .expect(403);

    // 404 unknown target user
    await request(app.getHttpServer())
      .get('/communities/a-community/users/nobody/notes')
      .set('Authorization', 'Bearer mod-token')
      .expect(404);

    // 400 validation errors: explicit label: null, unpaired context, foreign context, bad params
    await request(app.getHttpServer())
      .post('/communities/a-community/users/member/notes')
      .set('Authorization', 'Bearer mod-token')
      .send({ body: 'Note', label: null })
      .expect(400);
    await request(app.getHttpServer())
      .post('/communities/a-community/users/member/notes')
      .set('Authorization', 'Bearer mod-token')
      .send({ body: 'Note', context_type: 'post' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/communities/a-community/users/member/notes')
      .set('Authorization', 'Bearer mod-token')
      .send({ body: 'Note', context_type: 'post', context_id: 'post-b1' })
      .expect(400);

    // 404 unknown note on DELETE
    await request(app.getHttpServer())
      .delete('/communities/a-community/users/member/notes/missing-note')
      .set('Authorization', 'Bearer mod-token')
      .expect(404);
  });
});
