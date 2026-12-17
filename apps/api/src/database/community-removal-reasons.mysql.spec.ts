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
import { CommentRemovalService } from '../comments/comment-removals.service';
import { CommentsService } from '../comments/comments.service';
import { CommunityModerationLogService } from '../communities/community-moderation-log.service';
import { CommunityRemovalReasonsService } from '../communities/community-removal-reasons.service';
import { CommunityRuleAcceptanceService } from '../communities/community-rule-acceptance.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PostsService } from '../posts/posts.service';
import { snapshotBefore } from './enum-history';
import { loadMigrations, runMigrations } from './migrate';
import { MYSQL_CHARSET } from './mysql-charset';
import { runSqlScript } from './sql-script';

const migrationsDir = resolve(__dirname, '../../../../data/migrations');
const VERSION = '050_create_community_removal_reasons';

const snapshot = readFileSync(
  resolve(__dirname, '../../../../data/community.sql'),
  'utf8',
).replace(/^CREATE DATABASE[^;]*;\s*USE community;/, '');

const preceding = snapshotBefore(snapshot, '050');

const integration =
  process.env.MYSQL_INTEGRATION_TEST === 'true' ? describe : describe.skip;

integration('community removal reasons (MySQL)', () => {
  const database = `removal_reasons_${randomBytes(4).toString('hex')}`;
  const credentials = {
    host: process.env.MYSQL_HOST ?? '127.0.0.1',
    port: Number(process.env.MYSQL_PORT ?? 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    charset: MYSQL_CHARSET,
  };
  let connection: Connection;
  let pool: Pool;
  let reasons: CommunityRemovalReasonsService;
  let posts: PostsService;
  let commentRemovals: CommentRemovalService;

  beforeAll(async () => {
    connection = await createConnection({
      ...credentials,
      multipleStatements: true,
    });
    await runSqlScript(
      connection,
      `CREATE DATABASE ${database}; USE ${database}; ${preceding}`,
    );
    const allMigrations = await loadMigrations(migrationsDir);
    await runMigrations(connection, allMigrations, () => undefined);

    pool = createPool({ ...credentials, database });
    const log = new CommunityModerationLogService(pool);
    const notifications = new NotificationsService(pool);
    const ruleAcceptance = new CommunityRuleAcceptanceService(pool);
    reasons = new CommunityRemovalReasonsService(pool, log);
    posts = new PostsService(
      pool,
      notifications,
      ruleAcceptance,
      log,
      undefined,
      undefined,
      undefined,
      reasons,
    );
    const comments = new CommentsService(pool, notifications, ruleAcceptance);
    commentRemovals = new CommentRemovalService(
      pool,
      comments,
      notifications,
      log,
      reasons,
    );

    await pool.execute(
      `INSERT INTO users (id, username, email, password_hash) VALUES
       ('u-mod', 'mod_1', 'mod1@example.com', 'hash'),
       ('u-alice', 'alice', 'alice@example.com', 'hash')`,
    );
    await pool.execute(
      `INSERT INTO communities (id, name, creator_id) VALUES ('c-1', 'rust', 'u-mod')`,
    );
    await pool.execute(
      `INSERT INTO posts (id, community_id, author_id, title, content, type)
       VALUES ('p-1', 'c-1', 'u-alice', 'Post 1', 'Body', 'text')`,
    );
    await pool.execute(
      `INSERT INTO comments (id, post_id, author_id, content)
       VALUES ('cm-1', 'p-1', 'u-alice', 'Comment 1')`,
    );
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
    await connection?.query(`DROP DATABASE IF EXISTS ${database}`);
    await connection?.end();
  });

  it('records migration 050, manages removal reasons, and notifies author with public reason only', async () => {
    const [applied] = await connection.query<RowDataPacket[]>(
      'SELECT version FROM schema_migrations WHERE version = ?',
      [VERSION],
    );
    expect(applied).toHaveLength(1);

    const r1 = await reasons.create('rust', 'u-mod', {
      title: 'Spam',
      message: 'Do not post spam.',
    });
    const r2 = await reasons.create('rust', 'u-mod', {
      title: 'Off-topic',
      message: 'Keep posts on topic.',
    });

    const reordered = await reasons.reorder('rust', 'u-mod', [r2.id, r1.id]);
    expect(reordered.items.map((item) => item.id)).toEqual([r2.id, r1.id]);

    await posts.removeContent(
      'p-1',
      {
        reason: 'Internal mod note',
        removal_reason_id: r1.id,
        message_to_author: 'Please review our spam guidelines.',
      },
      'u-mod',
    );

    const [postRows] = await connection.query<RowDataPacket[]>(
      'SELECT removal_reason, removal_reason_id FROM posts WHERE id = ?',
      ['p-1'],
    );
    expect(postRows[0].removal_reason).toBe('Internal mod note');
    expect(postRows[0].removal_reason_id).toBe(r1.id);

    const [notifRows] = await connection.query<RowDataPacket[]>(
      `SELECT metadata FROM notifications WHERE subject_id = 'p-1' AND type = 'content_removed'`,
    );
    const metadata = (
      typeof notifRows[0].metadata === 'string'
        ? JSON.parse(notifRows[0].metadata)
        : notifRows[0].metadata
    ) as Record<string, unknown>;
    expect(metadata.removal_reason_title).toBe('Spam');
    expect(metadata.removal_reason_message).toBe(
      'Please review our spam guidelines.',
    );
    expect(JSON.stringify(metadata)).not.toContain('Internal mod note');

    // Soft deleting the removal reason keeps historical reference on posts.
    await reasons.remove('rust', r1.id, 'u-mod');
    const [afterDelete] = await connection.query<RowDataPacket[]>(
      'SELECT removal_reason_id FROM posts WHERE id = ?',
      ['p-1'],
    );
    expect(afterDelete[0].removal_reason_id).toBe(r1.id);

    // Comment removal with r2 uses template message when message_to_author is omitted.
    await commentRemovals.remove('cm-1', { removal_reason_id: r2.id }, 'u-mod');
    const [cmNotif] = await connection.query<RowDataPacket[]>(
      `SELECT metadata FROM notifications WHERE subject_id = 'cm-1' AND type = 'content_removed'`,
    );
    const cmMeta = (
      typeof cmNotif[0].metadata === 'string'
        ? JSON.parse(cmNotif[0].metadata)
        : cmNotif[0].metadata
    ) as Record<string, unknown>;
    expect(cmMeta.removal_reason_title).toBe('Off-topic');
    expect(cmMeta.removal_reason_message).toBe('Keep posts on topic.');
  });
});
