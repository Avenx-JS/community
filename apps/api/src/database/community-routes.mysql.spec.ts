import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createConnection,
  createPool,
  type Connection,
  type Pool,
} from 'mysql2/promise';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../app.module';
import { MYSQL_POOL } from '../auth/auth.service';
import { SafeApiExceptionFilter } from '../common/safe-api-exception.filter';
import { MYSQL_CHARSET } from './mysql-charset';
import { runSqlScript } from './sql-script';

const snapshot = readFileSync(
  resolve(__dirname, '../../../../data/community.sql'),
  'utf8',
).replace(/^CREATE DATABASE[^;]*;\s*USE community;/, '');

// GET /communities/:name/posts and /stats over HTTP, through the whole
// application and a real MySQL server. The e2e suites answer by comparing SQL
// constants, so a statement that MySQL rejects passes there and is a 500 in a
// deployment (#160). Opt in with MYSQL_INTEGRATION_TEST=true and MYSQL_*
// credentials that may create and drop a scratch database; skipped otherwise.
const integration =
  process.env.MYSQL_INTEGRATION_TEST === 'true' ? describe : describe.skip;

integration('community routes over HTTP (MySQL)', () => {
  const database = `community_routes_${randomBytes(4).toString('hex')}`;
  const credentials = {
    host: process.env.MYSQL_HOST ?? '127.0.0.1',
    port: Number(process.env.MYSQL_PORT ?? 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    charset: MYSQL_CHARSET,
  };
  let connection: Connection;
  let pool: Pool;
  let app: INestApplication<App>;
  const tokens: Record<string, string> = {};

  const get = (path: string, viewer?: string) => {
    const call = request(app.getHttpServer()).get(path);
    return viewer
      ? call.set('Authorization', `Bearer ${tokens[viewer]}`)
      : call;
  };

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
      INSERT INTO users (id, username, email, password_hash)
        VALUES ('owner', 'owner', 'owner@example.test', 'x');
      INSERT INTO communities (id, creator_id, name, visibility) VALUES
        ('c-public', 'owner', 'public_one', 'public'),
        ('c-private', 'owner', 'private_one', 'private'),
        ('c-deleted', 'owner', 'deleted_one', 'public'),
        ('c-suspended', 'owner', 'suspended_one', 'public');
      UPDATE communities SET deleted_at = UTC_TIMESTAMP(), deleted_by = 'owner'
        WHERE id = 'c-deleted';
      UPDATE communities SET suspended_at = UTC_TIMESTAMP()
        WHERE id = 'c-suspended';
      INSERT INTO posts (id, title, content, author_id, community_id) VALUES
        ('p-public', 'Public', 'Body', 'owner', 'c-public'),
        ('p-private', 'Private', 'Body', 'owner', 'c-private');
      INSERT INTO comments (id, post_id, author_id, content)
        VALUES ('m-public', 'p-public', 'owner', 'Comment');`);

    pool = createPool({ ...credentials, database, connectionLimit: 4 });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MYSQL_POOL)
      .useValue(pool)
      .compile();
    app = module.createNestApplication();
    // As in main.ts.
    app.useGlobalFilters(new SafeApiExceptionFilter(app.get(HttpAdapterHost)));
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    for (const username of ['member', 'outsider']) {
      const response = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          username,
          email: `${username}@example.test`,
          password: 'a long enough test password',
        })
        .expect(201);
      tokens[username] = (response.body as { accessToken: string }).accessToken;
    }
    await connection.query(`
      INSERT INTO community_subscriptions (user_id, community_id)
        SELECT id, 'c-private' FROM users WHERE username = 'member'`);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await connection?.query(`DROP DATABASE IF EXISTS ${database}`);
    await connection?.end();
  });

  it.each([undefined, 'outsider'])(
    'answers 200 for a public community (viewer: %s)',
    async (viewer) => {
      const posts = await get('/communities/public_one/posts', viewer).expect(
        200,
      );
      expect(posts.body).toMatchObject({ items: [{ id: 'p-public' }] });
      const stats = await get('/communities/public_one/stats', viewer).expect(
        200,
      );
      expect(stats.body).toMatchObject({ post_count: 1, comment_count: 1 });
    },
  );

  it('answers 200 for a member of a private community', async () => {
    const posts = await get('/communities/private_one/posts', 'member').expect(
      200,
    );
    expect(posts.body).toMatchObject({ items: [{ id: 'p-private' }] });
    const stats = await get('/communities/private_one/stats', 'member').expect(
      200,
    );
    expect(stats.body).toMatchObject({ member_count: 1, post_count: 1 });
  });

  it.each([
    // 'private_one' has a member and 'public_one' has none.
    ['members', ['public_one', 'private_one']],
    ['name', ['private_one', 'public_one']],
  ])('lists communities sorted by %s', async (sort, names) => {
    const response = await get(`/communities?sort=${sort}`).expect(200);
    const { items } = response.body as { items: { name: string }[] };
    expect(items.map(({ name }) => name)).toEqual(names);
  });

  it('refuses an unknown order', async () => {
    await get('/communities?sort=size').expect(400);
  });

  it('puts the community with more members first', async () => {
    await connection.query(`
      INSERT INTO communities (id, creator_id, name, created_at)
        VALUES ('c-large', 'owner', 'large_one', '2020-01-01 00:00:00');
      INSERT INTO community_subscriptions (user_id, community_id)
        VALUES ('owner', 'c-large')`);
    const response = await get('/communities?sort=members').expect(200);
    const { items } = response.body as { items: { name: string }[] };
    expect(items.map(({ name }) => name)).toEqual([
      'large_one',
      'public_one',
      'private_one',
    ]);
  });

  describe.each(['posts', 'stats'])('/communities/:name/%s', (route) => {
    it.each([undefined, 'outsider'])(
      'answers 403 for a private community to a non-member (viewer: %s)',
      async (viewer) => {
        const response = await get(
          `/communities/private_one/${route}`,
          viewer,
        ).expect(403);
        expect(response.body).toMatchObject({ reason: 'private_community' });
      },
    );

    it.each(['unknown_one', 'deleted_one', 'suspended_one'])(
      'answers 404 for %s',
      async (name) => {
        await get(`/communities/${name}/${route}`, 'member').expect(404);
      },
    );
  });
});
