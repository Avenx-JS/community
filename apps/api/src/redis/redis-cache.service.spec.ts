import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { Readable } from 'node:stream';
import { MemoryCacheService } from './fallbacks/memory-cache.service';
import { RedisCacheService } from './redis-cache.service';

describe('MemoryCacheService', () => {
  let cache: MemoryCacheService;

  beforeEach(() => {
    cache = new MemoryCacheService();
  });

  it('sets and gets cached values', async () => {
    await cache.set('key1', { foo: 'bar' });
    const result = await cache.get<{ foo: string }>('key1');
    expect(result).toEqual({ foo: 'bar' });
  });

  it('returns null for missing or expired keys', async () => {
    expect(await cache.get('missing')).toBeNull();

    await cache.set('short-lived', 'value', { ttlSeconds: -1 });
    expect(await cache.get('short-lived')).toBeNull();
  });

  it('deletes by key and by pattern', async () => {
    await cache.set('post:1', 'p1');
    await cache.set('post:2', 'p2');
    await cache.set('user:1', 'u1');

    await cache.del('post:1');
    expect(await cache.get('post:1')).toBeNull();
    expect(await cache.get('post:2')).toBe('p2');

    await cache.delByPattern('post:*');
    expect(await cache.get('post:2')).toBeNull();
    expect(await cache.get('user:1')).toBe('u1');
  });

  it('implements getOrSet', async () => {
    let callCount = 0;
    const factory = (): Promise<{ count: number }> => {
      callCount++;
      return Promise.resolve({ count: callCount });
    };

    const res1 = await cache.getOrSet('counter', factory, { ttlSeconds: 60 });
    expect(res1).toEqual({ count: 1 });
    expect(callCount).toBe(1);

    const res2 = await cache.getOrSet('counter', factory, { ttlSeconds: 60 });
    expect(res2).toEqual({ count: 1 });
    expect(callCount).toBe(1);
  });
});

function createGlobMatcher(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`);
}

interface FakeRedisOptions {
  keyPrefix?: string;
}

function createPrefixedRedisFake(options: FakeRedisOptions = {}) {
  const keyPrefix = options.keyPrefix ?? '';
  const store = new Map<string, string>();
  const scanMatches: string[] = [];
  const unlinkCalls: string[][] = [];

  const client = {
    options: { keyPrefix },
    get: jest.fn((key: string): Promise<string | null> => {
      return Promise.resolve(store.get(`${keyPrefix}${key}`) ?? null);
    }),
    set: jest.fn((key: string, value: string): Promise<'OK'> => {
      store.set(`${keyPrefix}${key}`, value);
      return Promise.resolve('OK');
    }),
    del: jest.fn((key: string): Promise<number> => {
      return Promise.resolve(store.delete(`${keyPrefix}${key}`) ? 1 : 0);
    }),
    // Matches ioredis: SCAN sends MATCH verbatim and returns raw prefixed keys.
    scanStream: jest.fn(({ match }: { match: string; count?: number }) => {
      scanMatches.push(match);
      const regex = createGlobMatcher(match);
      const matching = [...store.keys()].filter((rawKey) => regex.test(rawKey));
      return Readable.from(matching.length > 0 ? [matching] : [], {
        objectMode: true,
      });
    }),
    // Matches ioredis: UNLINK re-applies keyPrefix to every key argument.
    unlink: jest.fn((...keys: string[]): Promise<number> => {
      unlinkCalls.push(keys);
      let removed = 0;
      for (const key of keys) {
        if (store.delete(`${keyPrefix}${key}`)) {
          removed += 1;
        }
      }
      return Promise.resolve(removed);
    }),
  };

  return {
    redis: client as unknown as Redis,
    raw: client,
    store,
    scanMatches,
    unlinkCalls,
  };
}

describe('RedisCacheService keyPrefix handling', () => {
  it('evicts keys written by set() when delByPattern() runs with the default keyPrefix', async () => {
    const fake = createPrefixedRedisFake({ keyPrefix: 'avenx:' });
    const cache = new RedisCacheService(fake.redis);

    await cache.set('session:abc', { kind: 'valid', userId: 'u-1' });
    await cache.set('session:def', { kind: 'valid', userId: 'u-2' });
    await cache.set('post:1', { title: 'keep me' });
    // Sibling tenant sharing the same Redis DB must never be touched.
    fake.store.set('other:cache:session:xyz', '{"kind":"valid"}');

    expect(fake.store.has('avenx:cache:session:abc')).toBe(true);

    await cache.delByPattern('session:*');

    expect(fake.scanMatches).toEqual(['avenx:cache:session:*']);
    expect(fake.store.has('avenx:cache:session:abc')).toBe(false);
    expect(fake.store.has('avenx:cache:session:def')).toBe(false);
    expect(await cache.get('session:abc')).toBeNull();
    expect(fake.store.has('avenx:cache:post:1')).toBe(true);
    expect(fake.store.has('other:cache:session:xyz')).toBe(true);
  });

  it('works with a custom keyPrefix and an empty keyPrefix', async () => {
    for (const keyPrefix of ['custom:', '']) {
      const fake = createPrefixedRedisFake({ keyPrefix });
      const cache = new RedisCacheService(fake.redis);

      await cache.set('session:x', { kind: 'valid' });
      await cache.delByPattern('session:*');

      expect(fake.scanMatches).toEqual([`${keyPrefix}cache:session:*`]);
      expect(fake.store.has(`${keyPrefix}cache:session:x`)).toBe(false);
      expect(await cache.get('session:x')).toBeNull();
    }
  });

  it('unlinks matched keys in batches of 500', async () => {
    const fake = createPrefixedRedisFake({ keyPrefix: 'avenx:' });
    const cache = new RedisCacheService(fake.redis);

    for (let i = 0; i < 650; i += 1) {
      await cache.set(`session:${i}`, { ok: true });
    }

    await cache.delByPattern('session:*');

    expect(fake.unlinkCalls.map((batch) => batch.length)).toEqual([500, 150]);
    expect(fake.store.size).toBe(0);
  });

  it('ignores raw keys that do not match the client keyPrefix', async () => {
    const fake = createPrefixedRedisFake({ keyPrefix: 'avenx:' });
    fake.raw.scanStream.mockReturnValue(
      Readable.from([['other:cache:session:1', 'avenx:cache:session:2']], {
        objectMode: true,
      }),
    );
    fake.store.set('avenx:cache:session:2', '{"kind":"valid"}');
    fake.store.set('other:cache:session:1', '{"kind":"valid"}');
    const cache = new RedisCacheService(fake.redis);

    await cache.delByPattern('session:*');

    expect(fake.unlinkCalls).toEqual([['cache:session:2']]);
    expect(fake.store.has('avenx:cache:session:2')).toBe(false);
    expect(fake.store.has('other:cache:session:1')).toBe(true);
  });

  it('logs a warning without throwing when scanStream fails', async () => {
    const fake = createPrefixedRedisFake({ keyPrefix: 'avenx:' });
    fake.raw.scanStream.mockReturnValue(
      new Readable({
        objectMode: true,
        read() {
          this.destroy(new Error('scan failed'));
        },
      }),
    );
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const cache = new RedisCacheService(fake.redis);

    await expect(cache.delByPattern('session:*')).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      'Redis cache delByPattern failed for "session:*": scan failed',
    );
    warn.mockRestore();
  });
});
