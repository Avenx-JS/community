import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type Redis from 'ioredis';
import type { Pool } from 'mysql2/promise';
import { MYSQL_POOL } from '../auth/auth.service';
import { readPositiveInteger } from '../common/read-positive-integer';
import { DataExportQueueService } from '../queues/data-export-queue.service';
import { EmailQueueService } from '../queues/email-queue.service';
import { RedisConfigService } from '../redis/redis-config.service';
import { REDIS_CLIENT } from '../redis/redis.types';

export const CHECK_STATUSES = ['ok', 'down', 'skipped'] as const;
export const READINESS_STATUSES = ['ok', 'degraded', 'down'] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];
export type ReadinessStatus = (typeof READINESS_STATUSES)[number];

export interface TimedCheck {
  status: CheckStatus;
  latency_ms: number | null;
}

export interface QueueCheck {
  status: CheckStatus;
}

export interface ReadinessReport {
  status: ReadinessStatus;
  checks: {
    mysql: TimedCheck;
    redis: TimedCheck;
    queues: QueueCheck;
  };
}

export class CheckTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Timed out after ${timeoutMs} ms`);
    this.name = 'CheckTimeoutError';
  }
}

// Settles with `work`, or rejects once `timeoutMs` has passed. The work itself
// cannot be cancelled; a late rejection is absorbed by Promise.race.
export function withTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new CheckTimeoutError(timeoutMs)),
      timeoutMs,
    );
    timer.unref();
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export function readBooleanFlag(name: string, fallback: boolean): boolean {
  const configured = process.env[name];
  if (configured === undefined || configured === '') {
    return fallback;
  }
  if (configured !== 'true' && configured !== 'false') {
    throw new Error(`${name} must be true or false`);
  }
  return configured === 'true';
}

// Readiness of this instance: can it serve requests right now?
//
// Required: MySQL. Without it no route works, so its failure answers 503.
// Optional by default: Redis and the BullMQ queues. Every Redis consumer falls
// back at runtime (in-memory rate limits and cache, local pub/sub bus, direct
// email delivery and in-process exports), so the API keeps working while
// Redis is down; the instance reports `degraded` and stays in rotation. Taking
// every instance out of rotation because a shared Redis is down would turn a
// degraded service into a full outage. HEALTH_REDIS_REQUIRED=true makes Redis
// required for deployments that prefer to fail instead.
//
// The body carries statuses and latencies only. Error details, hostnames and
// connection settings go to the server log, never to the response.
@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);
  readonly timeoutMs = readPositiveInteger('HEALTH_CHECK_TIMEOUT_MS', 1000);
  readonly cacheMs = readPositiveInteger('HEALTH_CHECK_CACHE_MS', 1000);
  readonly redisRequired = readBooleanFlag('HEALTH_REDIS_REQUIRED', false);
  private cached?: { report: ReadinessReport; expiresAt: number };
  private inFlight?: Promise<ReadinessReport>;
  private shuttingDown = false;

  constructor(
    @Inject(MYSQL_POOL) private readonly pool: Pool,
    private readonly redisConfig: RedisConfigService,
    private readonly emailQueue: EmailQueueService,
    private readonly dataExportQueue: DataExportQueueService,
    @Optional()
    @Inject(REDIS_CLIENT)
    private readonly redis?: Redis | null,
  ) {}

  // Called on SIGTERM: from now on readiness answers `down`, so a load
  // balancer stops routing here before the server closes.
  markShuttingDown(): void {
    this.shuttingDown = true;
  }

  get isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  async readiness(): Promise<ReadinessReport> {
    const report = await this.currentReport();
    return this.shuttingDown ? { ...report, status: 'down' } : report;
  }

  // Serves a report for HEALTH_CHECK_CACHE_MS, and lets concurrent callers
  // share one run, so frequent polling costs at most one round of checks per
  // window.
  private currentReport(): Promise<ReadinessReport> {
    if (this.cached && this.cached.expiresAt > Date.now()) {
      return Promise.resolve(this.cached.report);
    }
    if (!this.inFlight) {
      this.inFlight = this.runChecks()
        .then((report) => {
          this.cached = { report, expiresAt: Date.now() + this.cacheMs };
          return report;
        })
        .finally(() => {
          this.inFlight = undefined;
        });
    }
    return this.inFlight;
  }

  private async runChecks(): Promise<ReadinessReport> {
    const [mysql, redis, queues] = await Promise.all([
      this.checkMysql(),
      this.checkRedis(),
      this.checkQueues(),
    ]);
    return {
      status: this.overallStatus(mysql, redis, queues),
      checks: { mysql, redis, queues },
    };
  }

  private overallStatus(
    mysql: TimedCheck,
    redis: TimedCheck,
    queues: QueueCheck,
  ): ReadinessStatus {
    if (mysql.status === 'down') {
      return 'down';
    }
    if (redis.status === 'down' && this.redisRequired) {
      return 'down';
    }
    if (redis.status === 'down' || queues.status === 'down') {
      return 'degraded';
    }
    return 'ok';
  }

  private checkMysql(): Promise<TimedCheck> {
    return this.probe('mysql', () => this.pool.query('SELECT 1'));
  }

  private async checkRedis(): Promise<TimedCheck> {
    if (!this.redisConfig.isEnabled) {
      return { status: 'skipped', latency_ms: null };
    }
    const redis = this.redis;
    if (!redis) {
      // Configured, but the client could not connect at startup: the process
      // runs on the in-memory fallbacks until it is restarted.
      this.logger.warn(
        'Readiness check redis failed: Redis is configured but its client did not start; in-memory fallbacks are in use',
      );
      return { status: 'down', latency_ms: null };
    }
    return this.probe('redis', () => redis.ping());
  }

  private async checkQueues(): Promise<QueueCheck> {
    if (!this.redisConfig.isEnabled) {
      return { status: 'skipped' };
    }
    const { status } = await this.probe('queues', () =>
      Promise.all([this.emailQueue.ping(), this.dataExportQueue.ping()]),
    );
    return { status };
  }

  private async probe(
    name: string,
    check: () => Promise<unknown>,
  ): Promise<TimedCheck> {
    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);
    try {
      // Promise.resolve().then() also turns a synchronous throw into a
      // rejection.
      await withTimeout(Promise.resolve().then(check), this.timeoutMs);
      return { status: 'ok', latency_ms: elapsed() };
    } catch (error) {
      this.logger.warn(
        `Readiness check ${name} failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { status: 'down', latency_ms: elapsed() };
    }
  }
}
