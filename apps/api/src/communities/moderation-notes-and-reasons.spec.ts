/* eslint-disable @typescript-eslint/require-await */
import { describe, expect, it } from '@jest/globals';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { CommentRemovalService } from '../comments/comment-removals.service';
import type { CommentsService } from '../comments/comments.service';
import { ModmailService } from '../modmail/modmail.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { PostsService } from '../posts/posts.service';
import { CommunityReportsService } from '../reports/community-reports.service';
import { CommunityBansService } from './community-bans.service';
import { CommunityModerationLogService } from './community-moderation-log.service';
import { CommunityRemovalReasonsService } from './community-removal-reasons.service';
import type { CommunityRuleAcceptanceService } from './community-rule-acceptance.service';
import {
  CommunityUserNotesService,
  type ModNotesSummaryDto,
} from './community-user-notes.service';

describe('Mod notes summaries across moderator views', () => {
  const summaryMap = new Map<string, ModNotesSummaryDto>([
    ['u1', { count: 2, latest_label: 'warning' }],
  ]);

  const fakeNotes = {
    summarizeForUsers: async (
      _executor: unknown,
      _communityId: string,
      userIds: readonly string[],
    ) => {
      const result = new Map<string, ModNotesSummaryDto>();
      for (const id of userIds) {
        const found = summaryMap.get(id);
        if (found) result.set(id, found);
      }
      return result;
    },
  } as unknown as CommunityUserNotesService;

  it('includes mod_notes on CommunityBansService.list', async () => {
    const pool = {
      execute: async (sql: string) => {
        if (sql.includes('FROM communities c')) {
          return [[{ id: 'c1', creator_id: 'm1', can_moderate: 1 }], []];
        }
        if (sql.includes('SELECT COUNT(*) AS total')) {
          return [[{ total: 1 }], []];
        }
        return [
          [
            {
              id: 'b1',
              user_id: 'u1',
              username: 'alice',
              reason: 'Spam',
              created_by_username: 'mod1',
              created_at: new Date('2026-12-01T00:00:00Z'),
              expires_at: null,
              lifted_at: null,
              lifted_by_username: null,
              lift_reason: null,
              active: 1,
            },
          ],
          [],
        ];
      },
    } as unknown as Pool;

    const bans = new CommunityBansService(
      pool,
      {} as CommunityModerationLogService,
      fakeNotes,
    );
    const result = await bans.list('rust', 'm1', {
      active: 'active',
      page: 1,
      limit: 20,
    });
    expect(result.items[0].mod_notes).toEqual({
      count: 2,
      latest_label: 'warning',
    });
  });

  it('includes mod_notes on ModmailService.getCommunity but omits it on getOwn', async () => {
    const threadRow = {
      id: 't1',
      community_id: 'c1',
      community_name: 'rust',
      user_id: 'u1',
      username: 'alice',
      subject: 'Question',
      status: 'open',
      started_by: 'user',
      created_at: new Date('2026-12-01T00:00:00Z'),
      last_message_at: new Date('2026-12-01T00:00:00Z'),
    };
    const pool = {
      execute: async (sql: string) => {
        if (sql.includes('FROM communities c')) {
          return [
            [
              {
                id: 'c1',
                name: 'rust',
                creator_id: 'm1',
                visibility: 'public',
                can_moderate: 1,
              },
            ],
            [],
          ];
        }
        if (sql.includes('FROM modmail_threads t')) {
          return [[threadRow], []];
        }
        return [[], []];
      },
    } as unknown as Pool;

    const modmail = new ModmailService(
      pool,
      {} as NotificationsService,
      fakeNotes,
    );
    const modView = await modmail.getCommunity('rust', 'm1', 't1');
    expect(modView.mod_notes).toEqual({ count: 2, latest_label: 'warning' });

    const userView = await modmail.getOwn('u1', 't1');
    expect(userView.mod_notes).toBeUndefined();
    expect(userView).not.toHaveProperty('mod_notes');
  });

  it('includes mod_notes on CommunityReportsService.modQueue and findOne', async () => {
    const pool = {
      execute: async (sql: string) => {
        if (sql.includes('FROM communities c')) {
          return [[{ id: 'c1', can_moderate: 1 }], []];
        }
        if (sql.includes('GROUP BY target_type, target_id')) {
          if (sql.includes('COUNT(*) AS total')) {
            return [[{ total: 1 }], []];
          }
          return [
            [
              {
                target_type: 'post',
                target_id: 'p1',
                report_count: 1,
                reporter_count: 1,
                first_reported_at: new Date('2026-12-01T00:00:00Z'),
                last_reported_at: new Date('2026-12-01T00:00:00Z'),
              },
            ],
            [],
          ];
        }
        if (sql.includes('FROM posts p LEFT JOIN users u')) {
          return [
            [
              {
                id: 'p1',
                post_id: null,
                title: 'Hello',
                excerpt: 'Body',
                author_id: 'u1',
                author_username: 'alice',
                author_deleted_at: null,
                created_at: new Date('2026-12-01T00:00:00Z'),
                removed_at: null,
              },
            ],
            [],
          ];
        }
        if (sql.includes('FROM user_reports ur')) {
          return [
            [
              {
                id: 'rep-1',
                target_type: 'post',
                target_id: 'p1',
                reason: 'spam',
                description: null,
                created_at: new Date('2026-12-01T00:00:00Z'),
                community_status: 'open',
                community_reviewed_at: null,
                community_reviewed_by_username: null,
              },
            ],
            [],
          ];
        }
        return [[], []];
      },
    } as unknown as Pool;

    const reports = new CommunityReportsService(
      pool,
      {} as CommunityModerationLogService,
      {} as PostsService,
      {} as CommentRemovalService,
      fakeNotes,
    );

    const queue = await reports.modQueue('rust', 'm1', {
      sort: 'oldest',
      page: 1,
      limit: 20,
    });
    expect(queue.items[0].mod_notes).toEqual({
      count: 2,
      latest_label: 'warning',
    });

    const detail = await reports.findOne('rust', 'm1', 'rep-1');
    expect(detail.mod_notes).toEqual({
      count: 2,
      latest_label: 'warning',
    });
  });
});

describe('Public removal reasons on content removal', () => {
  function createRemovalPool() {
    const notifications: Array<Record<string, unknown>> = [];
    const logs: Array<Record<string, unknown>> = [];
    const updates: Array<{ sql: string; values: unknown[] }> = [];

    const execute = async (sql: string, values: unknown[] = []) => {
      if (sql.startsWith('UPDATE ')) {
        updates.push({ sql, values });
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes('FROM posts') && sql.includes('FOR UPDATE')) {
        return [
          [
            {
              id: 'p1',
              author_id: 'author-1',
              community_id: 'c1',
              title: 'My Post',
              removed_at: null,
              removed_by_admin: 0,
              can_moderate: 1,
            },
          ],
          [],
        ];
      }
      if (sql.includes('FROM comments') && sql.includes('FOR UPDATE')) {
        return [
          [
            {
              id: 'cm1',
              post_id: 'p1',
              author_id: 'author-1',
              content: 'My Comment',
              community_id: 'c1',
              removed_at: null,
              removed_by_admin: 0,
              post_removed_at: null,
              can_moderate: 1,
            },
          ],
          [],
        ];
      }
      if (sql.includes('SELECT removed_at, removed_by, removal_reason')) {
        return [
          [
            {
              removed_at: new Date('2026-12-01T00:00:00Z'),
              removed_by: 'mod-1',
              removal_reason: 'Internal note',
              removed_by_admin: 0,
            },
          ],
          [],
        ];
      }
      return [[], []];
    };

    const connection = {
      execute,
      beginTransaction: async () => undefined,
      commit: async () => undefined,
      rollback: async () => undefined,
      release: () => undefined,
    } as unknown as PoolConnection;

    const pool = {
      execute,
      getConnection: async () => connection,
    } as unknown as Pool;

    const notificationService = {
      record: async (_conn: unknown, entry: Record<string, unknown>) => {
        notifications.push(entry);
      },
    } as unknown as NotificationsService;

    const moderationLog = {
      record: async (_conn: unknown, entry: Record<string, unknown>) => {
        logs.push(entry);
      },
    } as unknown as CommunityModerationLogService;

    const removalReasons = {
      findActiveForCommunity: async (
        _exec: unknown,
        _communityId: string,
        reasonId: string,
      ) => ({
        id: reasonId,
        title: 'Rule 1: Spam',
        message: 'Template message',
      }),
    } as unknown as CommunityRemovalReasonsService;

    return {
      pool,
      notifications,
      logs,
      updates,
      notificationService,
      moderationLog,
      removalReasons,
    };
  }

  it('sends public reason title + overridden message to author on post removal without leaking internal reason', async () => {
    const h = createRemovalPool();
    const posts = new PostsService(
      h.pool,
      h.notificationService,
      {} as CommunityRuleAcceptanceService,
      h.moderationLog,
      undefined,
      undefined,
      undefined,
      h.removalReasons,
    );
    (
      posts as unknown as { readReviewable: () => Promise<unknown> }
    ).readReviewable = async () => ({ id: 'p1', removed: true });

    await posts.removeContent(
      'p1',
      {
        reason: 'Internal secret mod note',
        removal_reason_id: 'rr-1',
        message_to_author: 'Custom public message',
      },
      'mod-1',
    );

    expect(h.updates[0].sql).toContain('removal_reason_id = ?');
    expect(h.notifications[0]).toMatchObject({
      type: 'content_removed',
      metadata: {
        post_title: 'My Post',
        removal_reason_title: 'Rule 1: Spam',
        removal_reason_message: 'Custom public message',
      },
    });
    expect(JSON.stringify(h.notifications[0])).not.toContain(
      'Internal secret mod note',
    );
    expect(h.logs[0]).toMatchObject({
      action: 'post_removed',
      metadata: {
        reason: 'Internal secret mod note',
        removal_reason_id: 'rr-1',
        removal_reason_title: 'Rule 1: Spam',
      },
    });
  });

  it('sends template message on comment removal when message_to_author is omitted', async () => {
    const h = createRemovalPool();
    const commentsService = {
      readFlat: async () => ({
        id: 'cm1',
        post_id: 'p1',
        content: 'My Comment',
      }),
    } as unknown as CommentsService;
    const removals = new CommentRemovalService(
      h.pool,
      commentsService,
      h.notificationService,
      h.moderationLog,
      h.removalReasons,
    );

    await removals.remove(
      'cm1',
      {
        reason: 'Internal comment note',
        removal_reason_id: 'rr-1',
      },
      'mod-1',
    );

    expect(h.updates[0].sql).toContain('removal_reason_id = ?');
    expect(h.notifications[0]).toMatchObject({
      type: 'content_removed',
      metadata: {
        excerpt: 'My Comment',
        removal_reason_title: 'Rule 1: Spam',
        removal_reason_message: 'Template message',
      },
    });
    expect(JSON.stringify(h.notifications[0])).not.toContain(
      'Internal comment note',
    );
  });

  it('wires CommunityRemovalReasonsService through real CommunityModerationLogService without dropping metadata', async () => {
    const insertedLogs: Array<{ sql: string; values: unknown[] }> = [];
    const execute = async (sql: string, values: unknown[] = []) => {
      if (sql.includes('FROM communities c')) {
        return [
          [
            {
              id: 'c1',
              name: 'rust',
              creator_id: 'mod-1',
              visibility: 'public',
              can_moderate: 1,
            },
          ],
          [],
        ];
      }
      if (sql.includes('COUNT(*) AS active_count')) {
        return [[{ active_count: 0, max_pos: null }], []];
      }
      if (sql.includes('FROM users WHERE id = ?')) {
        return [[{ username: 'mod_one' }], []];
      }
      if (sql.startsWith('INSERT INTO community_moderation_actions')) {
        insertedLogs.push({ sql, values });
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes('FROM community_removal_reasons')) {
        return [
          [
            {
              id: values[0] ?? 'rr-1',
              title: 'Spam',
              message: 'No spam.',
              rule_index: null,
              position: 0,
              created_at: new Date('2026-12-01T00:00:00Z'),
              updated_at: new Date('2026-12-01T00:00:00Z'),
            },
          ],
          [],
        ];
      }
      return [{ affectedRows: 1 }, []];
    };
    const connection = {
      execute,
      beginTransaction: async () => undefined,
      commit: async () => undefined,
      rollback: async () => undefined,
      release: () => undefined,
    } as unknown as PoolConnection;
    const pool = {
      execute,
      getConnection: async () => connection,
    } as unknown as Pool;

    const realLog = new CommunityModerationLogService(pool);
    const service = new CommunityRemovalReasonsService(pool, realLog);
    await service.create('rust', 'mod-1', {
      title: 'Spam',
      message: 'No spam.',
    });

    expect(insertedLogs).toHaveLength(1);
    const metadataJson = insertedLogs[0].values[7] as string;
    expect(JSON.parse(metadataJson)).toEqual({
      removal_reason_title: 'Spam',
    });
  });
});
