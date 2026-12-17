import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { VoteTargetType } from './vote-scores';

export type OwnVote = -1 | 1;

// The viewer's own votes on one page of targets: one lookup over the page's
// ids on unique_user_target (user_id, target_type, target_id), never a query
// per row, as loadSavedFlags does for saves. Bound to the viewer, so it can
// only ever report the caller's own votes.
export function ownVotesSql(idCount: number): string {
  return `SELECT target_id, value FROM votes WHERE user_id = ? AND target_type = ? AND target_id IN (${Array.from({ length: idCount }, () => '?').join(', ')})`;
}

// Votes keyed by target id; a target the viewer has not voted on is absent.
// An anonymous viewer, or an empty page, issues no query.
export async function loadOwnVotes(
  executor: Pick<Pool | PoolConnection, 'execute'>,
  targetType: VoteTargetType,
  viewerId: string | undefined,
  ids: readonly string[],
): Promise<Map<string, OwnVote>> {
  const unique = [...new Set(ids)];
  if (!viewerId || unique.length === 0) {
    return new Map();
  }
  const [rows] = await executor.execute<
    (RowDataPacket & { target_id: string; value: OwnVote })[]
  >(ownVotesSql(unique.length), [viewerId, targetType, ...unique]);
  return new Map(rows.map((row) => [row.target_id, row.value]));
}
