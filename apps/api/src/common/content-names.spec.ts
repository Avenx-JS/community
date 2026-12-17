import { loadOwnVotes } from '../votes/own-votes';
import { loadAuthorUsernames, loadCommunityLabels } from './content-names';

describe('what a page of content loads beside its rows', () => {
  const executor = (rows: unknown[] = []) => {
    const execute = jest.fn((sql: string, values: unknown[]) =>
      Promise.resolve([rows, [sql, values]]),
    );
    return { execute } as unknown as Parameters<
      typeof loadAuthorUsernames
    >[0] & { execute: typeof execute };
  };

  it('reads each author once and leaves out deleted accounts', async () => {
    const pool = executor([{ author_id: 'u1', username: 'sam' }]);
    const names = await loadAuthorUsernames(pool, ['u1', 'u2', 'u1']);
    expect([...names]).toEqual([['u1', 'sam']]);
    expect(pool.execute).toHaveBeenCalledTimes(1);
    const [sql, values] = pool.execute.mock.calls[0];
    expect(sql).toContain('deleted_at IS NULL');
    expect(values).toEqual(['u1', 'u2']);
  });

  it.each([
    [1, true],
    [0, false],
    ['1', true],
  ])('reads the nsfw column %j as %s', async (nsfw, expected) => {
    const pool = executor([{ community_id: 'c1', name: 'garden', nsfw }]);
    const labels = await loadCommunityLabels(pool, ['c1']);
    expect(labels.get('c1')).toEqual({ name: 'garden', nsfw: expected });
  });

  it('reads only the votes of the viewer', async () => {
    const pool = executor([{ target_id: 'p1', value: -1 }]);
    const votes = await loadOwnVotes(pool, 'post', 'viewer', ['p1', 'p2']);
    expect([...votes]).toEqual([['p1', -1]]);
    const [sql, values] = pool.execute.mock.calls[0];
    expect(sql).toContain('WHERE user_id = ?');
    expect(values).toEqual(['viewer', 'post', 'p1', 'p2']);
  });

  it('issues no query for an empty page or an anonymous viewer', async () => {
    const pool = executor();
    await loadAuthorUsernames(pool, []);
    await loadCommunityLabels(pool, []);
    await loadOwnVotes(pool, 'comment', 'viewer', []);
    await loadOwnVotes(pool, 'comment', undefined, ['c1']);
    expect(pool.execute).not.toHaveBeenCalled();
  });
});
