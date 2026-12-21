import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';

export type VoteTargetType = 'post' | 'comment';

// The votes on one target: how many are up, how many down, and their sum.
// score = upvotes - downvotes always holds.
export interface VoteCounts {
  score: number;
  upvotes: number;
  downvotes: number;
}

// A target without votes.
export const NO_VOTES: Readonly<VoteCounts> = Object.freeze({
  score: 0,
  upvotes: 0,
  downvotes: 0,
});

// The vote counts of every target on one page, as a single grouped aggregate
// bounded to the page's ids: never a query or subquery per row. Served by
// idx_votes_target (target_type, target_id, value) as a covering index. A
// denormalised score column is the escalation if this is measured too slow;
// see the README ("Scores on content").
export function voteScoresSql(idCount: number): string {
  return `SELECT target_id, SUM(value = 1) AS upvotes, SUM(value = -1) AS downvotes FROM votes WHERE target_type = ? AND target_id IN (${Array.from({ length: idCount }, () => '?').join(', ')}) GROUP BY target_id`;
}

// Vote counts keyed by target id; a target without votes is absent, i.e.
// NO_VOTES. An empty page issues no query.
export async function loadVoteScores(
  executor: Pick<Pool | PoolConnection, 'execute'>,
  targetType: VoteTargetType,
  ids: readonly string[],
): Promise<Map<string, VoteCounts>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    return new Map();
  }
  const [rows] = await executor.execute<
    (RowDataPacket & {
      target_id: string;
      upvotes: number | string;
      downvotes: number | string;
    })[]
  >(voteScoresSql(unique.length), [targetType, ...unique]);
  return new Map(
    rows.map((row) => [
      row.target_id,
      toVoteCounts(row.upvotes, row.downvotes),
    ]),
  );
}

// MySQL returns SUM and COUNT as DECIMAL strings; NULL (no rows) is 0.
export function toVoteCounts(
  upvotes: number | string | null | undefined,
  downvotes: number | string | null | undefined,
): VoteCounts {
  const up = Number(upvotes ?? 0);
  const down = Number(downvotes ?? 0);
  return { score: up - down, upvotes: up, downvotes: down };
}

// Adds score, upvotes and downvotes to each item from one grouped query.
export async function withVoteScores<T extends { id: string }>(
  executor: Pick<Pool | PoolConnection, 'execute'>,
  targetType: VoteTargetType,
  items: T[],
): Promise<(T & VoteCounts)[]> {
  const scores = await loadVoteScores(
    executor,
    targetType,
    items.map((item) => item.id),
  );
  return items.map((item) => ({
    ...item,
    ...(scores.get(item.id) ?? NO_VOTES),
  }));
}
