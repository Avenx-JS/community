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
import { CommunityBansService } from '../communities/community-bans.service';
import { CommunityModerationLogService } from '../communities/community-moderation-log.service';
import { CommunityRuleAcceptanceService } from '../communities/community-rule-acceptance.service';
import { CommunityUserNotesService } from '../communities/community-user-notes.service';
import { ModmailService } from '../modmail/modmail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PostsService } from '../posts/posts.service';
import { CommunityReportsService } from '../reports/community-reports.service';
import { snapshotBefore } from './enum-history';
import { loadMigrations, runMigrations } from './migrate';
import { MYSQL_CHARSET } from './mysql-charset';
import { runSqlScript } from './sql-script';

const migrationsDir = resolve(__dirname, '../../../../data/migrations');
const VERSION = '049_create_community_user_notes';

const snapshot = readFileSync(
  resolve(__dirname, '../../../../data/community.sql'),
  'utf8',
).replace(/^CREATE DATABASE[^;]*;\s*USE community;/, '');

const preceding = snapshotBefore(snapshot, '049');

const integration =
  process.env.MYSQL_INTEGRATION_TEST === 'true' ? describe : describe.skip;

integration('community user notes (MySQL)', () => {
  const database = `user_notes_${randomBytes(4).toString('hex')}`;
  const credentials = {
    host: process.env.MYSQL_HOST ?? '127.0.0.1',
    port: Number(process.env.MYSQL_PORT ?? 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    charset: MYSQL_CHARSET,
  };
  let connection: Connection;
  let pool: Pool;
  let notes: CommunityUserNotesService;
  let bans: CommunityBansService;
  let modmail: ModmailService;
  let reports: CommunityReportsService;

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
    notes = new CommunityUserNotesService(pool, log);
    bans = new CommunityBansService(pool, log, notes);
    modmail = new ModmailService(pool, notifications, notes);
    const posts = new PostsService(pool, notifications, ruleAcceptance, log);
    const comments = new CommentsService(pool, notifications, ruleAcceptance);
    const commentRemovals = new CommentRemovalService(
      pool,
      comments,
      notifications,
      log,
    );
    reports = new CommunityReportsService(
      pool,
      log,
      posts,
      commentRemovals,
      notes,
    );

    await pool.execute(
      `INSERT INTO users (id, username, email, password_hash) VALUES
       ('u-mod-a', 'mod_a', 'moda@example.com', 'hash'),
       ('u-mod-b', 'mod_b', 'modb@example.com', 'hash'),
       ('u-alice', 'alice', 'alice@example.com', 'hash')`,
    );
    await pool.execute(
      `INSERT INTO communities (id, name, creator_id) VALUES
       ('c-a', 'comm_a', 'u-mod-a'),
       ('c-b', 'comm_b', 'u-mod-b')`,
    );
    await pool.execute(
      `INSERT INTO posts (id, community_id, author_id, title, content, type)
       VALUES ('p-a', 'c-a', 'u-alice', 'Post A', 'Body', 'text')`,
    );
    await pool.execute(
      `INSERT INTO user_reports (id, reporter_id, target_type, target_id, community_id, reason, community_status)
       VALUES ('rep-a', 'u-mod-a', 'post', 'p-a', 'c-a', 'spam', 'open')`,
    );
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
    await connection?.query(`DROP DATABASE IF EXISTS ${database}`);
    await connection?.end();
  });

  it('records migration 049 and isolates notes per community while surfacing mod_notes summaries', async () => {
    const [applied] = await connection.query<RowDataPacket[]>(
      'SELECT version FROM schema_migrations WHERE version = ?',
      [VERSION],
    );
    expect(applied).toHaveLength(1);

    const created = await notes.create('comm_a', 'alice', 'u-mod-a', {
      body: 'First warning for spam',
      label: 'warning',
      context_type: 'post',
      context_id: 'p-a',
    });
    expect(created.label).toBe('warning');

    // Community B moderator cannot see notes from Community A.
    const listInB = await notes.list('comm_b', 'alice', 'u-mod-b', {
      page: 1,
      limit: 20,
    });
    expect(listInB.total).toBe(0);

    // Modqueue & report detail show mod_notes.
    const queue = await reports.modQueue('comm_a', 'u-mod-a', {
      sort: 'oldest',
      page: 1,
      limit: 20,
    });
    expect(queue.items[0].mod_notes).toEqual({
      count: 1,
      latest_label: 'warning',
    });
    const detail = await reports.findOne('comm_a', 'u-mod-a', 'rep-a');
    expect(detail.mod_notes).toEqual({ count: 1, latest_label: 'warning' });

    // Modmail: moderator sees mod_notes, user never sees it.
    const thread = await modmail.startAsUser('comm_a', 'u-alice', {
      subject: 'Hello',
      body: 'Question',
    });
    const modThread = await modmail.getCommunity(
      'comm_a',
      'u-mod-a',
      thread.id,
    );
    expect(modThread.mod_notes).toEqual({ count: 1, latest_label: 'warning' });
    const userThread = await modmail.getOwn('u-alice', thread.id);
    expect(userThread).not.toHaveProperty('mod_notes');

    // Ban list shows mod_notes.
    await bans.ban('comm_a', { username: 'alice', reason: 'Spam' }, 'u-mod-a');
    const banList = await bans.list('comm_a', 'u-mod-a', {
      active: 'active',
      page: 1,
      limit: 20,
    });
    expect(banList.items[0].mod_notes).toEqual({
      count: 1,
      latest_label: 'warning',
    });

    // Soft-delete & moderation log.
    await notes.remove('comm_a', 'alice', created.id, 'u-mod-a');
    const afterDelete = await notes.list('comm_a', 'alice', 'u-mod-a', {
      page: 1,
      limit: 20,
    });
    expect(afterDelete.total).toBe(0);
  });
});
