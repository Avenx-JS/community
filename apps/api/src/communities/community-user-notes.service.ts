import {
  BadRequestException,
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
import type {
  CreateCommunityUserNoteDto,
  ListCommunityUserNotesDto,
  UserNoteContextType,
  UserNoteLabel,
} from './dto/community-user-note.dto';

export interface CommunityUserNoteDto {
  id: string;
  username: string | null;
  author_username: string | null;
  body: string;
  label: UserNoteLabel;
  context_type: UserNoteContextType | null;
  context_id: string | null;
  created_at: string;
}

export interface CommunityUserNoteListDto {
  items: CommunityUserNoteDto[];
  page: number;
  limit: number;
  total: number;
}

export interface ModNotesSummaryDto {
  count: number;
  latest_label: UserNoteLabel | null;
}

interface TargetUserRow extends RowDataPacket {
  id: string;
  username: string;
}

interface NoteRow extends RowDataPacket {
  id: string;
  username: string | null;
  author_username: string | null;
  body: string;
  label: UserNoteLabel;
  context_type: UserNoteContextType | null;
  context_id: string | null;
  created_at: Date | string;
}

interface NoteSummaryRow extends RowDataPacket {
  user_id: string;
  note_count: number | string;
  latest_label: UserNoteLabel | null;
}

interface CountRow extends RowDataPacket {
  total: number | string;
}

const visibleUsername = (alias: string) =>
  `CASE WHEN ${alias}.deleted_at IS NULL THEN ${alias}.username END`;

const TARGET_USER_SQL =
  'SELECT id, username FROM users WHERE username = ? AND deleted_at IS NULL LIMIT 1';

const NOTE_SELECT = `SELECT n.id,
         ${visibleUsername('subject')} AS username,
         ${visibleUsername('author')} AS author_username,
         n.body, n.label, n.context_type, n.context_id, n.created_at
       FROM community_user_notes n
       JOIN users subject ON subject.id = n.user_id
       LEFT JOIN users author ON author.id = n.author_id`;

const CONTEXT_CHECK_SQL: Record<UserNoteContextType, string> = {
  post: 'SELECT id FROM posts WHERE id = ? AND community_id = ? LIMIT 1',
  comment:
    'SELECT c.id FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ? AND p.community_id = ? LIMIT 1',
  modmail:
    'SELECT id FROM modmail_threads WHERE id = ? AND community_id = ? LIMIT 1',
};

const toIso = (value: Date | string) => new Date(value).toISOString();

function toNote(row: NoteRow): CommunityUserNoteDto {
  return {
    id: row.id,
    username: row.username,
    author_username: row.author_username,
    body: row.body,
    label: row.label,
    context_type: row.context_type,
    context_id: row.context_id,
    created_at: toIso(row.created_at),
  };
}

// Moderator-only notes on users within a single community.
// Never visible to the subject user, never exported in /users/me/export
// (they are moderator records about the user, not user-authored data), and
// never shared across communities.
//
// Deletion policy: any current moderator (or creator) of the community may
// soft-delete any note in that community, because notes are shared team
// memory and individual moderators may step down or leave.
@Injectable()
export class CommunityUserNotesService {
  constructor(
    @Inject(MYSQL_POOL) private readonly pool: Pool,
    private readonly moderationLog: CommunityModerationLogService,
  ) {}

  async list(
    communityName: string,
    username: string,
    actorId: string,
    query: ListCommunityUserNotesDto,
  ): Promise<CommunityUserNoteListDto> {
    const community = await this.requireModerator(
      this.pool,
      communityName,
      actorId,
    );
    const targetUser = await this.findTargetUser(this.pool, username);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const [countRows] = await this.pool.execute<CountRow[]>(
      `SELECT COUNT(*) AS total
       FROM community_user_notes
       WHERE community_id = ? AND user_id = ? AND deleted_at IS NULL`,
      [community.id, targetUser.id],
    );
    const total = Number(countRows[0]?.total ?? 0);

    const [rows] = await this.pool.execute<NoteRow[]>(
      `${NOTE_SELECT}
       WHERE n.community_id = ? AND n.user_id = ? AND n.deleted_at IS NULL
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT ? OFFSET ?`,
      [community.id, targetUser.id, String(limit), String(offset)],
    );

    return {
      items: rows.map(toNote),
      page,
      limit,
      total,
    };
  }

  async create(
    communityName: string,
    username: string,
    actorId: string,
    input: CreateCommunityUserNoteDto,
  ): Promise<CommunityUserNoteDto> {
    if (
      (input.context_type === undefined) !==
      (input.context_id === undefined)
    ) {
      throw new BadRequestException(
        'context_type and context_id must be provided together',
      );
    }

    return inTransaction(this.pool, async (connection) => {
      const community = await this.requireModerator(
        connection,
        communityName,
        actorId,
        true,
      );
      const targetUser = await this.findTargetUser(connection, username);

      const contextType = input.context_type ?? null;
      const contextId = input.context_id ?? null;
      if (contextType !== null && contextId !== null) {
        const [contextRows] = await connection.execute<RowDataPacket[]>(
          CONTEXT_CHECK_SQL[contextType],
          [contextId, community.id],
        );
        if (contextRows.length === 0) {
          throw new BadRequestException(
            `Context ${contextType} does not belong to this community`,
          );
        }
      }

      const id = randomUUID();
      const label = input.label ?? 'note';
      await connection.execute<ResultSetHeader>(
        `INSERT INTO community_user_notes
           (id, community_id, user_id, author_id, body, label, context_type, context_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          community.id,
          targetUser.id,
          actorId,
          input.body,
          label,
          contextType,
          contextId,
        ],
      );

      await this.moderationLog.record(connection, {
        actorId,
        communityId: community.id,
        action: 'user_note_added',
        targetType: 'user',
        targetId: targetUser.id,
        metadata: {
          username: targetUser.username,
          note_id: id,
          label,
        },
      });

      const [rows] = await connection.execute<NoteRow[]>(
        `${NOTE_SELECT} WHERE n.id = ? LIMIT 1`,
        [id],
      );
      return toNote(rows[0]);
    });
  }

  async remove(
    communityName: string,
    username: string,
    noteId: string,
    actorId: string,
  ): Promise<void> {
    await inTransaction(this.pool, async (connection) => {
      const community = await this.requireModerator(
        connection,
        communityName,
        actorId,
        true,
      );
      const targetUser = await this.findTargetUser(connection, username);

      const [rows] = await connection.execute<RowDataPacket[]>(
        `SELECT id FROM community_user_notes
         WHERE id = ? AND community_id = ? AND user_id = ? AND deleted_at IS NULL
         LIMIT 1 FOR UPDATE`,
        [noteId, community.id, targetUser.id],
      );
      if (rows.length === 0) {
        throw new NotFoundException('Note not found');
      }

      await connection.execute<ResultSetHeader>(
        'UPDATE community_user_notes SET deleted_at = UTC_TIMESTAMP() WHERE id = ? AND deleted_at IS NULL',
        [noteId],
      );

      await this.moderationLog.record(connection, {
        actorId,
        communityId: community.id,
        action: 'user_note_deleted',
        targetType: 'user',
        targetId: targetUser.id,
        metadata: {
          username: targetUser.username,
          note_id: noteId,
        },
      });
    });
  }

  // Batch summary of active notes per user within one community, for
  // moderator-facing views (modqueue, report detail, modmail detail, ban list).
  async summarizeForUsers(
    executor: Pool | PoolConnection,
    communityId: string,
    userIds: readonly string[],
  ): Promise<Map<string, ModNotesSummaryDto>> {
    const uniqueIds = [...new Set(userIds.filter((id) => id.length > 0))];
    const summaries = new Map<string, ModNotesSummaryDto>();
    if (uniqueIds.length === 0) {
      return summaries;
    }

    const placeholders = uniqueIds.map(() => '?').join(', ');
    const [rows] = await executor.execute<NoteSummaryRow[]>(
      `SELECT user_id,
              COUNT(*) AS note_count,
              SUBSTRING_INDEX(
                GROUP_CONCAT(label ORDER BY created_at DESC, id DESC),
                ',',
                1
              ) AS latest_label
       FROM community_user_notes
       WHERE community_id = ?
         AND user_id IN (${placeholders})
         AND deleted_at IS NULL
       GROUP BY user_id`,
      [communityId, ...uniqueIds],
    );

    for (const row of rows) {
      summaries.set(row.user_id, {
        count: Number(row.note_count),
        latest_label: row.latest_label ?? null,
      });
    }
    return summaries;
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
        'Only the community creator or moderators can manage user notes',
      );
    }
    return community;
  }

  private async findTargetUser(
    executor: Pool | PoolConnection,
    username: string,
  ): Promise<TargetUserRow> {
    const [rows] = await executor.execute<TargetUserRow[]>(TARGET_USER_SQL, [
      username,
    ]);
    const user = rows[0];
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }
}
