/* eslint-disable @typescript-eslint/require-await */
import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { describe, expect, it } from '@jest/globals';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { CommunityModerationLogService } from './community-moderation-log.service';
import { CommunityRemovalReasonsService } from './community-removal-reasons.service';
import {
  CreateCommunityRemovalReasonDto,
  MAX_REMOVAL_REASONS_PER_COMMUNITY,
  ReorderCommunityRemovalReasonsDto,
  UpdateCommunityRemovalReasonDto,
} from './dto/community-removal-reason.dto';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

describe('CommunityRemovalReason DTOs', () => {
  it('validates CreateCommunityRemovalReasonDto', async () => {
    const dto = (await pipe.transform(
      {
        title: '  No spam  ',
        message: '  Please do not post promotional links.  ',
        rule_index: 2,
      },
      { type: 'body', metatype: CreateCommunityRemovalReasonDto },
    )) as CreateCommunityRemovalReasonDto;

    expect(dto).toEqual({
      title: 'No spam',
      message: 'Please do not post promotional links.',
      rule_index: 2,
    });
  });

  it.each([
    [{ title: '', message: 'msg' }, 'empty title'],
    [{ title: 'x'.repeat(101), message: 'msg' }, 'over-long title'],
    [{ title: 'ok', message: '' }, 'empty message'],
    [{ title: 'ok', message: 'msg', rule_index: 0 }, 'zero rule_index'],
  ] as [object, string][])(
    'rejects invalid CreateCommunityRemovalReasonDto (%s)',
    async (input) => {
      await expect(
        pipe.transform(input, {
          type: 'body',
          metatype: CreateCommunityRemovalReasonDto,
        }),
      ).rejects.toThrow();
    },
  );

  it('allows rule_index: null on UpdateCommunityRemovalReasonDto', async () => {
    const dto = (await pipe.transform(
      { rule_index: null },
      { type: 'body', metatype: UpdateCommunityRemovalReasonDto },
    )) as UpdateCommunityRemovalReasonDto;
    expect(dto.rule_index).toBeNull();
  });

  it('validates ReorderCommunityRemovalReasonsDto', async () => {
    const dto = (await pipe.transform(
      { ids: ['r2', 'r1'] },
      { type: 'body', metatype: ReorderCommunityRemovalReasonsDto },
    )) as ReorderCommunityRemovalReasonsDto;
    expect(dto.ids).toEqual(['r2', 'r1']);
  });
});

describe('CommunityRemovalReasonsService', () => {
  function createHarness(options?: {
    community?: { id: string; can_moderate: boolean } | null;
    activeCount?: number;
    ruleExists?: boolean;
    existingReason?: {
      id: string;
      title: string;
      message: string;
      rule_index: number | null;
      position: number;
    } | null;
    activeIds?: string[];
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
    const activeCount = options?.activeCount ?? 1;
    const ruleExists = options?.ruleExists ?? true;
    const existingReason =
      options?.existingReason === undefined
        ? {
            id: 'r1',
            title: 'Spam',
            message: 'No spam allowed.',
            rule_index: 1,
            position: 0,
            created_at: new Date('2026-12-01T00:00:00Z'),
            updated_at: new Date('2026-12-01T00:00:00Z'),
          }
        : options.existingReason;
    const activeIds = options?.activeIds ?? ['r1', 'r2'];

    const executed: Array<{ sql: string; values: unknown[] }> = [];
    const logged: unknown[] = [];

    const execute = async (sql: string, values: unknown[] = []) => {
      executed.push({ sql, values });
      if (sql.includes('FROM communities c')) {
        return [community ? [community] : [], []];
      }
      if (sql.includes('COUNT(*) AS active_count')) {
        return [[{ active_count: activeCount, max_pos: activeCount - 1 }], []];
      }
      if (sql.includes('FROM community_rule_documents d')) {
        return [ruleExists ? [{ position: values[2] }] : [], []];
      }
      if (sql.includes('SELECT id FROM community_removal_reasons')) {
        return [activeIds.map((id) => ({ id })), []];
      }
      if (sql.includes('FROM community_removal_reasons')) {
        if (
          sql.includes(
            'WHERE id = ? AND community_id = ? AND deleted_at IS NULL',
          )
        ) {
          return [existingReason ? [existingReason] : [], []];
        }
        return [
          existingReason
            ? [
                {
                  ...existingReason,
                  created_at: new Date('2026-12-01T00:00:00Z'),
                  updated_at: new Date('2026-12-01T00:00:00Z'),
                },
              ]
            : [],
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

    const service = new CommunityRemovalReasonsService(pool, moderationLog);
    return { service, pool, executed, logged };
  }

  it('enforces 404 community before 403 non-moderator', async () => {
    const missing = createHarness({ community: null });
    await expect(missing.service.list('missing', 'u1')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    const nonMod = createHarness({
      community: { id: 'comm-1', can_moderate: false },
    });
    await expect(nonMod.service.list('rust', 'u1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects creating beyond MAX_REMOVAL_REASONS_PER_COMMUNITY', async () => {
    const { service } = createHarness({
      activeCount: MAX_REMOVAL_REASONS_PER_COMMUNITY,
    });
    await expect(
      service.create('rust', 'mod-1', { title: 'T', message: 'M' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects rule_index not in current published rules', async () => {
    const { service } = createHarness({ ruleExists: false });
    await expect(
      service.create('rust', 'mod-1', {
        title: 'T',
        message: 'M',
        rule_index: 99,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates, updates, reorders, and soft-deletes removal reasons with logging', async () => {
    const { service, logged } = createHarness();
    await service.create('rust', 'mod-1', {
      title: 'Spam',
      message: 'No spam.',
      rule_index: 1,
    });
    await service.update('rust', 'r1', 'mod-1', { title: 'Updated Spam' });
    await service.reorder('rust', 'mod-1', ['r2', 'r1']);
    await service.remove('rust', 'r1', 'mod-1');

    expect(logged.map((entry) => (entry as { action: string }).action)).toEqual(
      [
        'removal_reason_created',
        'removal_reason_updated',
        'removal_reasons_reordered',
        'removal_reason_deleted',
      ],
    );
  });

  it('rejects reorder with duplicate or mismatched IDs', async () => {
    const { service } = createHarness({ activeIds: ['r1', 'r2'] });
    await expect(
      service.reorder('rust', 'mod-1', ['r1', 'r1']),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.reorder('rust', 'mod-1', ['r1']),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
