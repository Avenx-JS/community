import type { FakeVote } from './vote-scores';

// Answers what every page of content loads beside its rows: the authors'
// usernames and the communities' names (src/common/content-names.ts) and the
// viewer's own votes (src/votes/own-votes.ts). Null for any other statement.
// Names follow from the ids, so a fake need not store them.
export function answerContentNames(
  sql: string,
  values: unknown[],
  votes: readonly FakeVote[] = [],
): [unknown[], unknown[]] | null {
  const ids = values as string[];
  if (sql.startsWith('SELECT id AS author_id, username FROM users')) {
    return [
      ids.map((id) => ({ author_id: id, username: fakeUsername(id) })),
      [],
    ];
  }
  if (sql.startsWith('SELECT id AS community_id, name, nsfw')) {
    return [
      ids.map((id) => ({
        community_id: id,
        name: fakeCommunityName(id),
        nsfw: 0,
      })),
      [],
    ];
  }
  if (sql.startsWith('SELECT target_id, value FROM votes')) {
    const [userId, targetType, ...targets] = ids;
    return [
      votes.filter(
        (vote) =>
          vote.user_id === userId &&
          vote.target_type === targetType &&
          targets.includes(vote.target_id),
      ),
      [],
    ];
  }
  return null;
}

export const fakeUsername = (id: string) => `name_of_${id}`;
export const fakeCommunityName = (id: string) => `community_${id}`;
