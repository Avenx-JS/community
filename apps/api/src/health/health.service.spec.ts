import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import type { Pool } from 'mysql2/promise';
import type { DataExportQueueService } from '../queues/data-export-queue.service';
import type { EmailQueueService } from '../queues/email-queue.service';
import type { RedisConfigService } from '../redis/redis-config.service';
import {
  CheckTimeoutError,
  HealthService,
  readBooleanFlag,
  withTimeout,
} from './health.service';

const ENV_NAMES = [
  'HEALTH_CHECK_TIMEOUT_MS',
  'HEALTH_CHECK_CACHE_MS',
  'HEALTH_REDIS_REQUIRED',
];

type Probe = jest.Mock<(...args: unknown[]) => Promise<unknown>>;

function never(): Promise<never> {
  return new Promise<never>(() => undefined);
}

interface Fixture {
  service: HealthService;
  mysql: Probe;
  redis: Probe;
  emailQueue: Probe;
  exportQueue: Probe;
}

function createService(
  options: {
    redisEnabled?: boolean;
    redisClient?: 'connected' | 'missing';
  } = {},
): Fixture {
  const mysql: Probe = jest.fn(() => Promise.resolve([[{ 1: 1 }], []]));
  const redis: Probe = jest.fn(() => Promise.resolve('PONG'));
  const emailQueue: Probe = jest.fn(() => Promise.resolve());
  const exportQueue: Probe = jest.fn(() => Promise.resolve());
  const redisEnabled = options.redisEnabled ?? true;
  const client =
    (options.redisClient ?? 'connected') === 'connected'
      ? ({ ping: redis } as unknown as Redis)
      : null;

  const service = new HealthService(
    { query: mysql } as unknown as Pool,
    { isEnabled: redisEnabled } as RedisConfigService,
    { ping: emailQueue } as unknown as EmailQueueService,
    { ping: exportQueue } as unknown as DataExportQueueService,
    client,
  );
  return { service, mysql, redis, emailQueue, exportQueue };
}

describe('HealthService', () => {
  let previousEnvironment: Record<string, string | undefined>;
  let warn: jest.SpiedFunction<Logger['warn']>;

  beforeEach(() => {
    previousEnvironment = Object.fromEntries(
      ENV_NAMES.map((name) => [name, process.env[name]]),
    );
    for (const name of ENV_NAMES) {
      delete process.env[name];
    }
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    for (const [name, value] of Object.entries(previousEnvironment)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    jest.restoreAllMocks();
  });

  describe('configuration', () => {
    it('defaults to a 1 s timeout, a 1 s cache and optional Redis', () => {
      const { service } = createService();
      expect(service.timeoutMs).toBe(1000);
      expect(service.cacheMs).toBe(1000);
      expect(service.redisRequired).toBe(false);
    });

    it('reads HEALTH_CHECK_TIMEOUT_MS, HEALTH_CHECK_CACHE_MS and HEALTH_REDIS_REQUIRED', () => {
      process.env.HEALTH_CHECK_TIMEOUT_MS = '250';
      process.env.HEALTH_CHECK_CACHE_MS = '2000';
      process.env.HEALTH_REDIS_REQUIRED = 'true';
      const { service } = createService();
      expect(service.timeoutMs).toBe(250);
      expect(service.cacheMs).toBe(2000);
      expect(service.redisRequired).toBe(true);
    });

    it('rejects invalid values at startup', () => {
      process.env.HEALTH_CHECK_TIMEOUT_MS = '0';
      expect(() => createService()).toThrow(
        'HEALTH_CHECK_TIMEOUT_MS must be an integer between 1 and 86400',
      );
      delete process.env.HEALTH_CHECK_TIMEOUT_MS;
      process.env.HEALTH_REDIS_REQUIRED = 'yes';
      expect(() => createService()).toThrow(
        'HEALTH_REDIS_REQUIRED must be true or false',
      );
    });
  });

  describe('all dependencies up', () => {
    it('reports ok with a latency per timed check', async () => {
      const { service, mysql, redis, emailQueue, exportQueue } =
        createService();

      const report = await service.readiness();

      expect(report).toEqual({
        status: 'ok',
        checks: {
          mysql: { status: 'ok', latency_ms: expect.any(Number) },
          redis: { status: 'ok', latency_ms: expect.any(Number) },
          queues: { status: 'ok' },
        },
      });
      expect(mysql).toHaveBeenCalledWith('SELECT 1');
      expect(redis).toHaveBeenCalledTimes(1);
      expect(emailQueue).toHaveBeenCalledTimes(1);
      expect(exportQueue).toHaveBeenCalledTimes(1);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('Redis not configured', () => {
    it('skips Redis and the queues and stays ok', async () => {
      const { service, redis, emailQueue, exportQueue } = createService({
        redisEnabled: false,
        redisClient: 'missing',
      });

      const report = await service.readiness();

      expect(report).toEqual({
        status: 'ok',
        checks: {
          mysql: { status: 'ok', latency_ms: expect.any(Number) },
          redis: { status: 'skipped', latency_ms: null },
          queues: { status: 'skipped' },
        },
      });
      expect(redis).not.toHaveBeenCalled();
      expect(emailQueue).not.toHaveBeenCalled();
      expect(exportQueue).not.toHaveBeenCalled();
    });

    it('stays ok when Redis is not configured even with HEALTH_REDIS_REQUIRED=true', async () => {
      process.env.HEALTH_REDIS_REQUIRED = 'true';
      const { service } = createService({
        redisEnabled: false,
        redisClient: 'missing',
      });

      expect((await service.readiness()).status).toBe('ok');
    });
  });

  describe('MySQL down', () => {
    it('reports down when the query fails', async () => {
      const { service, mysql } = createService();
      mysql.mockRejectedValue(
        new Error('connect ECONNREFUSED 10.0.0.5:3306 user=community'),
      );

      const report = await service.readiness();

      expect(report.status).toBe('down');
      expect(report.checks.mysql).toEqual({
        status: 'down',
        latency_ms: expect.any(Number),
      });
      expect(report.checks.redis.status).toBe('ok');
      expect(JSON.stringify(report)).not.toMatch(
        /ECONNREFUSED|10\.0\.0\.5|user=/,
      );
      expect(warn).toHaveBeenCalledWith(
        'Readiness check mysql failed: connect ECONNREFUSED 10.0.0.5:3306 user=community',
      );
    });

    it('reports down when the pool throws synchronously', async () => {
      const { service, mysql } = createService();
      mysql.mockImplementation(() => {
        throw new Error('Pool is closed.');
      });

      expect((await service.readiness()).checks.mysql.status).toBe('down');
    });

    it('reports down when the query hangs past the timeout', async () => {
      process.env.HEALTH_CHECK_TIMEOUT_MS = '30';
      const { service, mysql } = createService();
      mysql.mockImplementation(never);

      const startedAt = Date.now();
      const report = await service.readiness();

      expect(Date.now() - startedAt).toBeLessThan(1000);
      expect(report.status).toBe('down');
      expect(report.checks.mysql.status).toBe('down');
      expect(report.checks.mysql.latency_ms).toBeGreaterThanOrEqual(25);
      expect(warn).toHaveBeenCalledWith(
        'Readiness check mysql failed: Timed out after 30 ms',
      );
    });
  });

  describe('Redis configured but down', () => {
    it('reports degraded when PING fails, since every Redis consumer falls back', async () => {
      const { service, redis, emailQueue, exportQueue } = createService();
      redis.mockRejectedValue(new Error('Connection is closed.'));
      emailQueue.mockRejectedValue(new Error('Connection is closed.'));
      exportQueue.mockRejectedValue(new Error('Connection is closed.'));

      const report = await service.readiness();

      expect(report).toEqual({
        status: 'degraded',
        checks: {
          mysql: { status: 'ok', latency_ms: expect.any(Number) },
          redis: { status: 'down', latency_ms: expect.any(Number) },
          queues: { status: 'down' },
        },
      });
    });

    it('reports down when PING fails and HEALTH_REDIS_REQUIRED=true', async () => {
      process.env.HEALTH_REDIS_REQUIRED = 'true';
      const { service, redis } = createService();
      redis.mockRejectedValue(new Error('Connection is closed.'));

      expect((await service.readiness()).status).toBe('down');
    });

    it('reports down for Redis when PING hangs past the timeout', async () => {
      process.env.HEALTH_CHECK_TIMEOUT_MS = '30';
      const { service, redis } = createService();
      redis.mockImplementation(never);

      const report = await service.readiness();

      expect(report.status).toBe('degraded');
      expect(report.checks.redis.status).toBe('down');
    });

    it('reports Redis down without latency when its client did not start (fallbacks in use)', async () => {
      const { service } = createService({ redisClient: 'missing' });

      const report = await service.readiness();

      expect(report.status).toBe('degraded');
      expect(report.checks.redis).toEqual({ status: 'down', latency_ms: null });
      expect(report.checks.queues.status).toBe('ok');
    });
  });

  describe('queues down', () => {
    it('reports degraded when one queue fails while Redis answers', async () => {
      const { service, exportQueue } = createService();
      exportQueue.mockRejectedValue(
        new Error('Data export queue is not initialised'),
      );

      const report = await service.readiness();

      expect(report).toEqual({
        status: 'degraded',
        checks: {
          mysql: { status: 'ok', latency_ms: expect.any(Number) },
          redis: { status: 'ok', latency_ms: expect.any(Number) },
          queues: { status: 'down' },
        },
      });
    });

    it('stays degraded, not down, when a queue hangs with HEALTH_REDIS_REQUIRED=true', async () => {
      process.env.HEALTH_REDIS_REQUIRED = 'true';
      process.env.HEALTH_CHECK_TIMEOUT_MS = '30';
      const { service, emailQueue } = createService();
      emailQueue.mockImplementation(never);

      const report = await service.readiness();

      expect(report.status).toBe('degraded');
      expect(report.checks.queues.status).toBe('down');
    });
  });

  describe('checks run in parallel', () => {
    it('bounds the whole round by one timeout when every check hangs', async () => {
      process.env.HEALTH_CHECK_TIMEOUT_MS = '50';
      const { service, mysql, redis, emailQueue, exportQueue } =
        createService();
      for (const probe of [mysql, redis, emailQueue, exportQueue]) {
        probe.mockImplementation(never);
      }

      const startedAt = Date.now();
      const report = await service.readiness();
      const elapsed = Date.now() - startedAt;

      expect(report.status).toBe('down');
      // Sequential checks would take at least 3 × 50 ms.
      expect(elapsed).toBeLessThan(140);
    });
  });

  describe('caching', () => {
    it('reuses a report within HEALTH_CHECK_CACHE_MS and checks again after it', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      const { service, mysql } = createService();

      await service.readiness();
      now.mockReturnValue(1_000_999);
      await service.readiness();
      expect(mysql).toHaveBeenCalledTimes(1);

      now.mockReturnValue(1_001_000);
      await service.readiness();
      expect(mysql).toHaveBeenCalledTimes(2);
    });

    it('shares one run between concurrent callers', async () => {
      const { service, mysql } = createService();
      let release: (value: unknown) => void = () => undefined;
      mysql.mockImplementation(
        () => new Promise((resolve) => (release = resolve)),
      );

      const pending = Promise.all([
        service.readiness(),
        service.readiness(),
        service.readiness(),
      ]);
      await Promise.resolve();
      release([[], []]);
      const reports = await pending;

      expect(mysql).toHaveBeenCalledTimes(1);
      expect(reports.map((report) => report.status)).toEqual([
        'ok',
        'ok',
        'ok',
      ]);
    });

    it('caches a failed round too, so polling a broken database stays cheap', async () => {
      const { service, mysql } = createService();
      mysql.mockRejectedValue(new Error('down'));

      await service.readiness();
      await service.readiness();

      expect(mysql).toHaveBeenCalledTimes(1);
    });
  });

  describe('shutdown', () => {
    it('reports down once shutdown has started, whatever the checks say', async () => {
      const { service } = createService();
      expect((await service.readiness()).status).toBe('ok');

      service.markShuttingDown();

      expect(service.isShuttingDown).toBe(true);
      const report = await service.readiness();
      expect(report.status).toBe('down');
      expect(report.checks.mysql.status).toBe('ok');
    });
  });
});

describe('withTimeout', () => {
  it('resolves with the work when it settles first', async () => {
    await expect(withTimeout(Promise.resolve('done'), 50)).resolves.toBe(
      'done',
    );
  });

  it('rejects with CheckTimeoutError when the work hangs', async () => {
    await expect(withTimeout(never(), 10)).rejects.toBeInstanceOf(
      CheckTimeoutError,
    );
  });

  it('absorbs a rejection that arrives after the timeout', async () => {
    let fail: (error: Error) => void = () => undefined;
    const late = new Promise<never>((_, reject) => (fail = reject));

    await expect(withTimeout(late, 10)).rejects.toBeInstanceOf(
      CheckTimeoutError,
    );
    fail(new Error('late'));
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
});

describe('readBooleanFlag', () => {
  const NAME = 'HEALTH_TEST_FLAG';

  afterEach(() => {
    delete process.env[NAME];
  });

  it.each([
    [undefined, false],
    ['', false],
    ['true', true],
    ['false', false],
  ])('%p -> %p', (value, expected) => {
    if (value !== undefined) {
      process.env[NAME] = value;
    }
    expect(readBooleanFlag(NAME, false)).toBe(expected);
  });

  it('rejects other values', () => {
    process.env[NAME] = '1';
    expect(() => readBooleanFlag(NAME, false)).toThrow(
      'HEALTH_TEST_FLAG must be true or false',
    );
  });
});
