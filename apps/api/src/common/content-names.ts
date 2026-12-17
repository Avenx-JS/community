import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { isSqlTrue } from './community-moderation';

type Executor = Pick<Pool | PoolConnection, 'execute'>;

const placeholders = (idCount: number) =>
  Array.from({ length: idCount }, () => '?').join(', ');

// The names a client shows beside content, read by primary key with one
// statement per page, never one per row. No public route finds a user or a
// community by id, so the content itself has to carry them.
export function authorUsernamesSql(idCount: number): string {
  return `SELECT id AS author_id, username FROM users WHERE id IN (${placeholders(idCount)}) AND deleted_at IS NULL`;
}

// Usernames keyed by user id. A deleted account is absent: its content stays,
// its placeholder name is nothing to show.
export async function loadAuthorUsernames(
  executor: Executor,
  userIds: readonly string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) {
    return new Map();
  }
  const [rows] = await executor.execute<
    (RowDataPacket & { author_id: string; username: string })[]
  >(authorUsernamesSql(unique.length), unique);
  return new Map(rows.map((row) => [row.author_id, row.username]));
}

export interface CommunityLabel {
  name: string;
  nsfw: boolean;
}

export function communityLabelsSql(idCount: number): string {
  return `SELECT id AS community_id, name, nsfw FROM communities WHERE id IN (${placeholders(idCount)})`;
}

// Keyed by community id. Whether the viewer may see the community was decided
// when its content was selected, so nothing is filtered here.
export async function loadCommunityLabels(
  executor: Executor,
  communityIds: readonly string[],
): Promise<Map<string, CommunityLabel>> {
  const unique = [...new Set(communityIds)];
  if (unique.length === 0) {
    return new Map();
  }
  const [rows] = await executor.execute<
    (RowDataPacket & {
      community_id: string;
      name: string;
      nsfw: number | string | boolean;
    })[]
  >(communityLabelsSql(unique.length), unique);
  return new Map(
    rows.map((row) => [
      row.community_id,
      { name: row.name, nsfw: isSqlTrue(row.nsfw) },
    ]),
  );
}
