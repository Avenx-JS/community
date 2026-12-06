import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppController } from '../app.controller';
import { AppService } from '../app.service';
import { MYSQL_POOL } from '../auth/auth.service';
import { DataExportQueueService } from '../queues/data-export-queue.service';
import { EmailQueueService } from '../queues/email-queue.service';
import { RedisConfigService } from '../redis/redis-config.service';
import { REDIS_CLIENT } from '../redis/redis.types';
import { HealthController } from './health.controller';
import { HealthService, type ReadinessReport } from './health.service';

type Probe = jest.Mock<(...args: unknown[]) => Promise<unknown>>;

describe('GET /health and GET /health/ready', () => {
  let app: INestApplication<App>;
  let mysql: Probe;
  let redis: Probe;
  let queue: Probe;

  async function start(redisEnabled = true): Promise<void> {
    const moduleRef = await Test.createTestingModule({
      controllers: [AppController, HealthController],
      providers: [
        AppService,
        HealthService,
        { provide: MYSQL_POOL, useValue: { query: mysql } },
        { provide: REDIS_CLIENT, useValue: { ping: redis } },
        { provide: RedisConfigService, useValue: { isEnabled: redisEnabled } },
        { provide: EmailQueueService, useValue: { ping: queue } },
        { provide: DataExportQueueService, useValue: { ping: queue } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    mysql = jest.fn(() => Promise.resolve([[], []]));
    redis = jest.fn(() => Promise.resolve('PONG'));
    queue = jest.fn(() => Promise.resolve());
  });

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  it('keeps GET /health dependency-free, even with MySQL down', async () => {
    mysql.mockRejectedValue(new Error('down'));
    await start();

    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
    expect(mysql).not.toHaveBeenCalled();
    expect(redis).not.toHaveBeenCalled();
  });

  it('answers 200 ok when every dependency is up', async () => {
    await start();

    const response = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      status: 'ok',
      checks: {
        mysql: { status: 'ok', latency_ms: expect.any(Number) },
        redis: { status: 'ok', latency_ms: expect.any(Number) },
        queues: { status: 'ok' },
      },
    });
  });

  it('answers 200 with skipped checks when Redis is not configured', async () => {
    await start(false);

    const response = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200);

    expect(response.body).toEqual({
      status: 'ok',
      checks: {
        mysql: { status: 'ok', latency_ms: expect.any(Number) },
        redis: { status: 'skipped', latency_ms: null },
        queues: { status: 'skipped' },
      },
    });
  });

  it('answers 200 degraded when Redis is down', async () => {
    redis.mockRejectedValue(new Error('Connection is closed.'));
    queue.mockRejectedValue(new Error('Connection is closed.'));
    await start();

    const response = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200);

    expect((response.body as ReadinessReport).status).toBe('degraded');
  });

  it('answers 503 when MySQL is down, without leaking internals', async () => {
    mysql.mockRejectedValue(
      new Error(
        "Access denied for user 'community'@'db.internal' (using password: YES)",
      ),
    );
    await start();

    const response = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(503);

    expect(response.body).toEqual({
      status: 'down',
      checks: {
        mysql: { status: 'down', latency_ms: expect.any(Number) },
        redis: { status: 'ok', latency_ms: expect.any(Number) },
        queues: { status: 'ok' },
      },
    });
    expect(response.text).not.toMatch(
      /community|db\.internal|password|denied/i,
    );
  });

  it('answers 503 once shutdown has started', async () => {
    await start();
    app.get(HealthService).markShuttingDown();

    const response = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(503);

    expect((response.body as ReadinessReport).status).toBe('down');
  });
});
