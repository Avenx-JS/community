import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  Pool,
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from 'mysql2/promise';
import { MYSQL_POOL } from '../auth/auth.service';
import { inTransaction, readCommunityRole } from './community-access';
import { CommunityModerationLogService } from './community-moderation-log.service';
import {
  MAX_REMOVAL_REASONS_PER_COMMUNITY,
  type CreateCommunityRemovalReasonDto,
  type UpdateCommunityRemovalReasonDto,
} from './dto/community-removal-reason.dto';

export interface CommunityRemovalReasonDto {
  id: string;
  title: string;
  message: string;
  rule_index: number | null;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface CommunityRemovalReasonListDto {
  items: CommunityRemovalReasonDto[];
}

export interface RemovalReasonTemplate {
  id: string;
  title: string;
  message: string;
}

interface RemovalReasonRow extends RowDataPacket {
  id: string;
  title: string;
  message: string;
  rule_index: number | null;
  position: number;
  created_at: Date | string;
  updated_at: Date | string;
}

const REASON_SELECT = `SELECT id, title, message, rule_index, position, created_at, updated_at
       FROM community_removal_reasons`;

const toIso = (value: Date | string) => new Date(value).toISOString();

function toReason(row: RemovalReasonRow): CommunityRemovalReasonDto {
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    rule_index: row.rule_index === null ? null : Number(row.rule_index),
    position: Number(row.position),
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

@Injectable()
export class CommunityRemovalReasonsService {
  constructor(
    @Inject(MYSQL_POOL) private readonly pool: Pool,
    private readonly moderationLog: CommunityModerationLogService,
  ) {}

  async list(
    communityName: string,
    actorId: string,
  ): Promise<CommunityRemovalReasonListDto> {
    const community = await this.requireModerator(
      this.pool,
      communityName,
      actorId,
    );
    const [rows] = await this.pool.execute<RemovalReasonRow[]>(
      `${REASON_SELECT}
       WHERE community_id = ? AND deleted_at IS NULL
       ORDER BY position ASC, created_at ASC, id ASC`,
      [community.id],
    );
    return { items: rows.map(toReason) };
  }

  async create(
    communityName: string,
    actorId: string,
    input: CreateCommunityRemovalReasonDto,
  ): Promise<CommunityRemovalReasonDto> {
    return inTransaction(this.pool, async (connection) => {
      const community = await this.requireModerator(
        connection,
        communityName,
        actorId,
        true,
      );

      const [statsRows] = await connection.execute<
        (RowDataPacket & {
          active_count: number | string;
          max_pos: number | string | null;
        })[]
      >(
        `SELECT COUNT(*) AS active_count, MAX(position) AS max_pos
         FROM community_removal_reasons
         WHERE community_id = ? AND deleted_at IS NULL
         FOR UPDATE`,
        [community.id],
      );
      const activeCount = Number(statsRows[0]?.active_count ?? 0);
      if (activeCount >= MAX_REMOVAL_REASONS_PER_COMMUNITY) {
        throw new ConflictException(
          `A community can have at most ${MAX_REMOVAL_REASONS_PER_COMMUNITY} active removal reasons`,
        );
      }

      const ruleIndex = input.rule_index ?? null;
      if (ruleIndex !== null) {
        await this.assertRuleExists(connection, community.id, ruleIndex);
      }

      const nextPosition =
        statsRows[0]?.max_pos === null || statsRows[0]?.max_pos === undefined
          ? 0
          : Number(statsRows[0].max_pos) + 1;
      const id = randomUUID();
      await connection.execute<ResultSetHeader>(
        `INSERT INTO community_removal_reasons
           (id, community_id, title, message, rule_index, position)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, community.id, input.title, input.message, ruleIndex, nextPosition],
      );

      await this.moderationLog.record(connection, {
        actorId,
        communityId: community.id,
        action: 'removal_reason_created',
        targetType: 'removal_reason',
        targetId: id,
        metadata: { title: input.title },
      });

      const [rows] = await connection.execute<RemovalReasonRow[]>(
        `${REASON_SELECT} WHERE id = ? LIMIT 1`,
        [id],
      );
      return toReason(rows[0]);
    });
  }

  async update(
    communityName: string,
    reasonId: string,
    actorId: string,
    input: UpdateCommunityRemovalReasonDto,
  ): Promise<CommunityRemovalReasonDto> {
    if (
      input.title === undefined &&
      input.message === undefined &&
      input.rule_index === undefined
    ) {
      throw new BadRequestException('No fields to update');
    }

    return inTransaction(this.pool, async (connection) => {
      const community = await this.requireModerator(
        connection,
        communityName,
        actorId,
        true,
      );

      const [existingRows] = await connection.execute<RemovalReasonRow[]>(
        `${REASON_SELECT}
         WHERE id = ? AND community_id = ? AND deleted_at IS NULL
         LIMIT 1 FOR UPDATE`,
        [reasonId, community.id],
      );
      const existing = existingRows[0];
      if (!existing) {
        throw new NotFoundException('Removal reason not found');
      }

      if (input.rule_index !== undefined && input.rule_index !== null) {
        await this.assertRuleExists(connection, community.id, input.rule_index);
      }

      const nextTitle = input.title ?? existing.title;
      const nextMessage = input.message ?? existing.message;
      const nextRuleIndex =
        input.rule_index === undefined ? existing.rule_index : input.rule_index;

      await connection.execute<ResultSetHeader>(
        `UPDATE community_removal_reasons
         SET title = ?, message = ?, rule_index = ?, updated_at = UTC_TIMESTAMP()
         WHERE id = ? AND deleted_at IS NULL`,
        [nextTitle, nextMessage, nextRuleIndex, reasonId],
      );

      await this.moderationLog.record(connection, {
        actorId,
        communityId: community.id,
        action: 'removal_reason_updated',
        targetType: 'removal_reason',
        targetId: reasonId,
        metadata: { title: nextTitle },
      });

      const [rows] = await connection.execute<RemovalReasonRow[]>(
        `${REASON_SELECT} WHERE id = ? LIMIT 1`,
        [reasonId],
      );
      return toReason(rows[0]);
    });
  }

  async remove(
    communityName: string,
    reasonId: string,
    actorId: string,
  ): Promise<void> {
    await inTransaction(this.pool, async (connection) => {
      const community = await this.requireModerator(
        connection,
        communityName,
        actorId,
        true,
      );

      const [rows] = await connection.execute<RemovalReasonRow[]>(
        `${REASON_SELECT}
         WHERE id = ? AND community_id = ? AND deleted_at IS NULL
         LIMIT 1 FOR UPDATE`,
        [reasonId, community.id],
      );
      const existing = rows[0];
      if (!existing) {
        throw new NotFoundException('Removal reason not found');
      }

      await connection.execute<ResultSetHeader>(
        'UPDATE community_removal_reasons SET deleted_at = UTC_TIMESTAMP() WHERE id = ? AND deleted_at IS NULL',
        [reasonId],
      );

      await this.moderationLog.record(connection, {
        actorId,
        communityId: community.id,
        action: 'removal_reason_deleted',
        targetType: 'removal_reason',
        targetId: reasonId,
        metadata: { title: existing.title },
      });
    });
  }

  async reorder(
    communityName: string,
    actorId: string,
    ids: string[],
  ): Promise<CommunityRemovalReasonListDto> {
    const uniqueIds = new Set(ids);
    if (uniqueIds.size !== ids.length) {
      throw new BadRequestException('Duplicate removal reason IDs');
    }

    return inTransaction(this.pool, async (connection) => {
      const community = await this.requireModerator(
        connection,
        communityName,
        actorId,
        true,
      );

      const [activeRows] = await connection.execute<
        (RowDataPacket & { id: string })[]
      >(
        `SELECT id FROM community_removal_reasons
         WHERE community_id = ? AND deleted_at IS NULL
         FOR UPDATE`,
        [community.id],
      );
      const activeIds = new Set(activeRows.map((row) => row.id));
      if (
        activeIds.size !== ids.length ||
        ids.some((id) => !activeIds.has(id))
      ) {
        throw new BadRequestException(
          'ids must contain every active removal reason ID in this community',
        );
      }

      for (let index = 0; index < ids.length; index += 1) {
        await connection.execute<ResultSetHeader>(
          'UPDATE community_removal_reasons SET position = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?',
          [index, ids[index]],
        );
      }

      await this.moderationLog.record(connection, {
        actorId,
        communityId: community.id,
        action: 'removal_reasons_reordered',
        targetType: 'community',
        targetId: community.id,
        metadata: { count: ids.length },
      });

      const [rows] = await connection.execute<RemovalReasonRow[]>(
        `${REASON_SELECT}
         WHERE community_id = ? AND deleted_at IS NULL
         ORDER BY position ASC, created_at ASC, id ASC`,
        [community.id],
      );
      return { items: rows.map(toReason) };
    });
  }

  // Validates that an active removal reason belongs to the target community,
  // returning its public title and default message for content_removed.
  async findActiveForCommunity(
    executor: Pool | PoolConnection,
    communityId: string,
    reasonId: string,
  ): Promise<RemovalReasonTemplate> {
    const [rows] = await executor.execute<
      (RowDataPacket & RemovalReasonTemplate)[]
    >(
      `SELECT id, title, message
       FROM community_removal_reasons
       WHERE id = ? AND community_id = ? AND deleted_at IS NULL
       LIMIT 1`,
      [reasonId, communityId],
    );
    const reason = rows[0];
    if (!reason) {
      throw new BadRequestException(
        'Removal reason does not belong to this community',
      );
    }
    return {
      id: reason.id,
      title: reason.title,
      message: reason.message,
    };
  }

  private async requireModerator(
    executor: Pool | PoolConnection,
    communityName: string,
    actorId: string,
    forUpdate = false,
  ) {
    const community = await readCommunityRole(
      executor,
      communityName,
      actorId,
      forUpdate,
    );
    if (!community.can_moderate) {
      throw new ForbiddenException(
        'Only the community creator or moderators can manage removal reasons',
      );
    }
    return community;
  }

  private async assertRuleExists(
    executor: Pool | PoolConnection,
    communityId: string,
    ruleIndex: number,
  ): Promise<void> {
    const [rows] = await executor.execute<RowDataPacket[]>(
      `SELECT r.position
       FROM community_rule_documents d
       JOIN community_rules r ON r.document_id = d.id
       WHERE d.community_id = ?
         AND d.version = (
           SELECT MAX(d2.version)
           FROM community_rule_documents d2
           WHERE d2.community_id = ?
         )
         AND r.position = ?
       LIMIT 1`,
      [communityId, communityId, ruleIndex],
    );
    if (rows.length === 0) {
      throw new BadRequestException(
        `Rule ${ruleIndex} does not exist in the current published rules`,
      );
    }
  }
}
