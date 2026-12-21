export interface FakeVote {
  user_id: string;
  target_type: 'post' | 'comment';
  target_id: string;
  value: -1 | 1;
}

// Answers the per-page vote count aggregate of loadVoteScores (src/votes/
// vote-scores.ts), or returns null for any other statement. Like the real
// GROUP BY, a target without votes has no row.
export function answerVoteScores(
  sql: string,
  values: unknown[],
  votes: readonly FakeVote[] = [],
): [unknown[], unknown[]] | null {
  if (!sql.startsWith('SELECT target_id, SUM(value = 1) AS upvotes')) {
    return null;
  }
  const [targetType, ...ids] = values as [string, ...string[]];
  const counts = new Map<string, { upvotes: number; downvotes: number }>();
  for (const vote of votes) {
    if (vote.target_type === targetType && ids.includes(vote.target_id)) {
      const count = counts.get(vote.target_id) ?? { upvotes: 0, downvotes: 0 };
      if (vote.value === 1) {
        count.upvotes += 1;
      } else {
        count.downvotes += 1;
      }
      counts.set(vote.target_id, count);
    }
  }
  return [
    [...counts].map(([target_id, count]) => ({ target_id, ...count })),
    [],
  ];
}
