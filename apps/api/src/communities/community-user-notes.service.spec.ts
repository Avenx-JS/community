/* eslint-disable @typescript-eslint/require-await */
import 'reflect-metadata';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { describe, expect, it } from '@jest/globals';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { EXPORT_SECTIONS } from '../users/data-export.service';
import { CommunityModerationLogService } from './community-moderation-log.service';
import { CommunityUserNotesService } from './community-user-notes.service';
import {
  CreateCommunityUserNoteDto,
  ListCommunityUserNotesDto,
} from './dto/community-user-note.dto';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

describe('CommunityUserNote DTOs', () => {
  it('validates and trims CreateCommunityUserNoteDto', async () => {
    const dto = (await pipe.transform(
      {
        body: '  Repeated off-topic links  ',
        label: 'warning',
        context_type: 'post',
        context_id: 'post-1',
      },
      { type: 'body', metatype: CreateCommunityUserNoteDto },
    )) as CreateCommunityUserNoteDto;

    expect(dto).toEqual({
      body: 'Repeated off-topic links',
      label: 'warning',
      context_type: 'post',
      context_id: 'post-1',
    });
  });

  it('defaults label to note', async () => {
    const dto = (await pipe.transform(
      { body: 'Helpful user' },
      { type: 'body', metatype: CreateCommunityUserNoteDto },
    )) as CreateCommunityUserNoteDto;
    expect(dto.label).toBe('note');
  });

  it.each([
    [{ body: '' }, 'empty body'],
    [{ body: 'x'.repeat(2001) }, 'over-long body'],
    [{ body: 'bad\u0000text' }, 'control char'],
    [{ body: 'ok', label: 'invalid_label' }, 'invalid label'],
    [{ body: 'ok', context_type: 'user', context_id: 'u1' }, 'invalid context'],
  ] as [object, string][])(
    'rejects invalid CreateCommunityUserNoteDto (%s)',
    async (input) => {
      await expect(
        pipe.transform(input, {
          type: 'body',
          metatype: CreateCommunityUserNoteDto,
        }),
      ).rejects.toThrow();
    },
  );

  it('validates ListCommunityUserNotesDto defaults and bounds', async () => {
    const dto = (await pipe.transform(
      {},
      { type: 'query', metatype: ListCommunityUserNotesDto },
    )) as ListCommunityUserNotesDto;
    expect(dto).toEqual({ page: 1, limit: 20 });
  });
});

describe('CommunityUserNotesService', () => {
  function createHarness(options?: {
    community?: { id: string; can_moderate: boolean } | null;
    targetUser?: { id: string; username: string } | null;
    contextExists?: boolean;
    noteExists?: boolean;
  }) {
    const community =
      options?.community === undefined
        ? {
            id: 'comm-1',
            name: 'rust',
            creator_id: 'mod-1',
            visibility: 'public',
            can_moderate: true,
          }
        : options.community;
    const targetUser =
      options?.targetUser === undefined
        ? { id: 'user-1', username: 'alice' }
        : options.targetUser;
    const contextExists = options?.contextExists ?? true;
    const noteExists = options?.noteExists ?? true;

    const executed: Array<{ sql: string; values: unknown[] }> = [];
    const logged: unknown[] = [];

    const execute = async (sql: string, values: unknown[] = []) => {
      executed.push({ sql, values });
      if (sql.includes('FROM communities c')) {
        return [community ? [community] : [], []];
      }
      if (sql.includes('FROM users WHERE username = ?')) {
        return [targetUser ? [targetUser] : [], []];
      }
      if (
        sql.includes('FROM posts WHERE id = ?') ||
        sql.includes('FROM comments c JOIN posts p') ||
        sql.includes('FROM modmail_threads WHERE id = ?')
      ) {
        return [contextExists ? [{ id: values[0] }] : [], []];
      }
      if (sql.includes('SELECT id FROM community_user_notes')) {
        return [noteExists ? [{ id: values[0] }] : [], []];
      }
      if (sql.includes('SELECT COUNT(*) AS total')) {
        return [[{ total: 1 }], []];
      }
      if (sql.includes('FROM community_user_notes n')) {
        return [
          [
            {
              id: 'note-1',
              username: 'alice',
              author_username: 'mod1',
              body: 'Warned once',
              label: 'warning',
              context_type: 'post',
              context_id: 'post-1',
              created_at: new Date('2026-12-01T00:00:00Z'),
            },
          ],
          [],
        ];
      }
      if (sql.includes('GROUP BY user_id')) {
        return [
          [{ user_id: 'user-1', note_count: 3, latest_label: 'abuse' }],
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

    const moderationLog = {
      record: async (_conn: unknown, entry: unknown) => {
        logged.push(entry);
      },
    } as unknown as CommunityModerationLogService;

    const service = new CommunityUserNotesService(pool, moderationLog);
    return { service, executed, logged };
  }

  it('enforces 404 community before 403 non-moderator', async () => {
    const missing = createHarness({ community: null });
    await expect(
      missing.service.list('missing', 'alice', 'user-2', {
        page: 1,
        limit: 20,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const nonMod = createHarness({
      community: { id: 'comm-1', can_moderate: false },
    });
    await expect(
      nonMod.service.list('rust', 'alice', 'user-2', { page: 1, limit: 20 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects unpaired context_type / context_id and foreign context', async () => {
    const { service } = createHarness({ contextExists: false });
    await expect(
      service.create('rust', 'alice', 'mod-1', {
        body: 'Note',
        label: 'note',
        context_type: 'post',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.create('rust', 'alice', 'mod-1', {
        body: 'Note',
        label: 'note',
        context_type: 'post',
        context_id: 'other-community-post',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a note and records user_note_added in the moderation log', async () => {
    const { service, logged } = createHarness();
    const created = await service.create('rust', 'alice', 'mod-1', {
      body: 'Warned once',
      label: 'warning',
      context_type: 'post',
      context_id: 'post-1',
    });

    expect(created).toMatchObject({
      username: 'alice',
      author_username: 'mod1',
      body: 'Warned once',
      label: 'warning',
      context_type: 'post',
      context_id: 'post-1',
    });
    expect(logged).toEqual([
      expect.objectContaining({
        actorId: 'mod-1',
        communityId: 'comm-1',
        action: 'user_note_added',
        targetType: 'user',
        targetId: 'user-1',
        metadata: expect.objectContaining({
          username: 'alice',
          label: 'warning',
        }),
      }),
    ]);
  });

  it('soft-deletes a note for any moderator and records user_note_deleted', async () => {
    const { service, executed, logged } = createHarness();
    await service.remove('rust', 'alice', 'note-1', 'mod-2');

    expect(
      executed.some((entry) =>
        entry.sql.includes(
          'UPDATE community_user_notes SET deleted_at = UTC_TIMESTAMP()',
        ),
      ),
    ).toBe(true);
    expect(logged).toEqual([
      expect.objectContaining({
        actorId: 'mod-2',
        communityId: 'comm-1',
        action: 'user_note_deleted',
        targetType: 'user',
        targetId: 'user-1',
        metadata: { username: 'alice', note_id: 'note-1' },
      }),
    ]);
  });

  it('summarizes notes per user within a community', async () => {
    const { service } = createHarness();
    const pool = (service as unknown as { pool: Pool }).pool;
    const summary = await service.summarizeForUsers(pool, 'comm-1', [
      'user-1',
      'user-2',
    ]);
    expect(summary.get('user-1')).toEqual({ count: 3, latest_label: 'abuse' });
    expect(summary.get('user-2')).toBeUndefined();
  });

  it('never exports community_user_notes in /users/me/export', () => {
    const sqls = EXPORT_SECTIONS.map(([, sql]) => sql).join('\n');
    expect(sqls).not.toContain('community_user_notes');
  });
});
