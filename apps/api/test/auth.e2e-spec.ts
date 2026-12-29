import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Logger, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { verify as argon2Verify } from 'argon2';
import { createHash, randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { PASSWORD_FORGOT_MESSAGE } from '../src/auth/auth.controller';
import {
  INSERT_APP_CODE_SQL,
  LOCK_APP_CODE_SQL,
  USE_APP_CODE_SQL,
  s256,
} from '../src/auth/app-authorization.service';
import {
  CHANGE_PASSWORD_SQL,
  CONSUME_RESET_TOKEN_SQL,
  DELETE_APP_CODES_SQL,
  INSERT_RESET_TOKEN_SQL,
  INVALID_RESET_TOKEN_MESSAGE,
  INVALIDATE_RESET_TOKENS_SQL,
  LOCK_PASSWORD_SQL,
  LOCK_RESET_TOKEN_SQL,
  MYSQL_POOL,
  RESET_ACCOUNT_BY_EMAIL_SQL,
  RESET_PASSWORD_SQL,
  RESET_TOKEN_OWNER_SQL,
} from '../src/auth/auth.service';
import {
  EmailTransport,
  type OutboundMessage,
} from '../src/email/email-transport';
import {
  ANONYMISE_ACCOUNT_SQL,
  CREATED_COMMUNITY_SQL,
  DELETE_PRIVATE_STATE_SQL,
  LOCK_ACCOUNT_SQL,
} from '../src/users/account-deletion.service';
import { ACTIVE_ADMINS_SQL } from '../src/users/users.service';
import {
  RateLimiterStore,
  type RateLimitResult,
} from '../src/redis/redis.types';
import { MemoryRateLimiterStore } from '../src/redis/fallbacks/memory-rate-limiter.store';

interface TestUser {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  created_at: Date;
  last_seen_at: Date | null;
  deleted_at?: Date | null;
}

function legacyScryptHash(password: string): Promise<string> {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      64,
      { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(
          `scrypt$16384$8$1$${salt.toString('base64url')}$${key.toString('base64url')}`,
        );
      },
    );
  });
}

// Applies the deleted_at predicate when, and only when, the query carries it.
const passesDeletedFilter = (sql: string, user: TestUser) =>
  !sql.includes('deleted_at IS NULL') || !user.deleted_at;

interface TestSession {
  token_hash: string;
  session_id: string;
  user_id: string;
  expires_at: Date;
}

interface TestRefreshToken {
  token_hash: string;
  session_id: string;
  user_id: string;
  expires_at: Date;
  used_at: Date | null;
  revoked_at: Date | null;
}

interface TestRateLimitBucket {
  requestCount: number;
  windowStartedAt: number;
  windowSeconds: number;
}

interface TestResetToken {
  token_hash: string;
  user_id: string;
  expires_at: Date;
  used_at: Date | null;
}

interface TestAppCode {
  code_hash: string;
  user_id: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  used_at: Date | null;
  expires_at: Date;
}

const FORGOT_IP_MAX = 8;
const RESET_IP_MAX = 12;

describe('Auth endpoints (e2e)', () => {
  let app: INestApplication<App>;
  let resetTokens: TestResetToken[];
  let appCodes: TestAppCode[];
  let sentEmails: OutboundMessage[];
  let failEmail: Error | null;
  let previousForgotIpMax: string | undefined;
  let previousResetIpMax: string | undefined;
  let users: TestUser[];
  let userInsertCount: number;
  let sessions: TestSession[];
  let refreshTokens: TestRefreshToken[];
  let rateLimitBuckets: Map<string, TestRateLimitBucket>;
  let restrictedUserIds: Set<string>;
  let previousPasswordChangeAccountMax: string | undefined;
  let previousLoginIpMax: string | undefined;
  let previousLoginIpWindow: string | undefined;
  let previousActivityWriteInterval: string | undefined;
  let activityUpdateAttempts: number;
  let activityUpdateWrites: number;
  let throwOnActivityUpdate: boolean;
  let pool: {
    execute: (sql: string, values: unknown[]) => Promise<[unknown, unknown]>;
    getConnection: () => Promise<{
      execute: (sql: string, values: unknown[]) => Promise<[unknown, unknown]>;
      beginTransaction: () => Promise<void>;
      commit: () => Promise<void>;
      rollback: () => Promise<void>;
      release: () => void;
    }>;
  };

  beforeEach(async () => {
    previousLoginIpMax = process.env.AUTH_LOGIN_IP_MAX;
    previousLoginIpWindow = process.env.AUTH_LOGIN_IP_WINDOW_SECONDS;
    previousActivityWriteInterval =
      process.env.USER_ACTIVITY_WRITE_INTERVAL_SECONDS;
    previousPasswordChangeAccountMax =
      process.env.AUTH_PASSWORD_CHANGE_ACCOUNT_MAX;
    previousForgotIpMax = process.env.AUTH_PASSWORD_FORGOT_IP_MAX;
    previousResetIpMax = process.env.AUTH_PASSWORD_RESET_IP_MAX;
    process.env.AUTH_PASSWORD_FORGOT_IP_MAX = String(FORGOT_IP_MAX);
    process.env.AUTH_PASSWORD_RESET_IP_MAX = String(RESET_IP_MAX);
    resetTokens = [];
    appCodes = [];
    sentEmails = [];
    failEmail = null;
    process.env.AUTH_LOGIN_IP_MAX = '2';
    process.env.AUTH_PASSWORD_CHANGE_ACCOUNT_MAX = '3';
    process.env.AUTH_LOGIN_IP_WINDOW_SECONDS = '60';
    process.env.USER_ACTIVITY_WRITE_INTERVAL_SECONDS = '300';
    activityUpdateAttempts = 0;
    activityUpdateWrites = 0;
    throwOnActivityUpdate = false;
    users = [];
    userInsertCount = 0;
    sessions = [];
    refreshTokens = [];
    rateLimitBuckets = new Map();
    restrictedUserIds = new Set();
    const execute = (
      sql: string,
      values: unknown[],
    ): Promise<[unknown, unknown]> => {
      if (sql === RESET_ACCOUNT_BY_EMAIL_SQL) {
        const [email] = values as [string];
        return Promise.resolve([
          users
            .filter(
              (user) =>
                !user.deleted_at &&
                user.email.localeCompare(email, undefined, {
                  sensitivity: 'base',
                }) === 0,
            )
            .map(({ id, email: stored }) => ({ id, email: stored })),
          [],
        ]);
      }
      if (sql === RESET_TOKEN_OWNER_SQL) {
        const [tokenHash] = values as [string];
        return Promise.resolve([
          resetTokens
            .filter((row) => row.token_hash === tokenHash)
            .map(({ user_id }) => ({ user_id })),
          [],
        ]);
      }
      if (sql.startsWith('INSERT INTO users')) {
        userInsertCount += 1;
        const [id, username, email, passwordHash] = values as [
          string,
          string,
          string,
          string,
        ];
        if (
          users.some(
            (user) =>
              user.username.toLowerCase() === username.toLowerCase() ||
              user.email === email,
          )
        ) {
          return Promise.reject(
            Object.assign(new Error('Duplicate'), { code: 'ER_DUP_ENTRY' }),
          );
        }
        users.push({
          id,
          username,
          email,
          password_hash: passwordHash,
          created_at: new Date(),
          last_seen_at: null,
        });
        return Promise.resolve([{ affectedRows: 1 }, []]);
      }
      if (sql.startsWith('SELECT id, username, email, password_hash')) {
        const [identifier] = values as [string, string];
        return Promise.resolve([
          users.filter(
            (user) =>
              (user.email === identifier ||
                user.username.toLowerCase() === identifier) &&
              passesDeletedFilter(sql, user),
          ),
          [],
        ]);
      }
      if (
        sql.startsWith(
          'SELECT username, display_name, bio, created_at, avatar_media_id,',
        )
      ) {
        const [username] = values as [string];
        return Promise.resolve([
          users.filter((user) => user.username === username),
          [],
        ]);
      }
      if (sql.startsWith('UPDATE users SET password_hash')) {
        const [passwordHash, userId, oldPasswordHash] = values as [
          string,
          string,
          string,
        ];
        const user = users.find(
          (entry) =>
            entry.id === userId && entry.password_hash === oldPasswordHash,
        );
        if (user) {
          user.password_hash = passwordHash;
        }
        return Promise.resolve([{ affectedRows: user ? 1 : 0 }, []]);
      }
      if (sql.includes('SET last_seen_at = UTC_TIMESTAMP()')) {
        activityUpdateAttempts += 1;
        if (throwOnActivityUpdate) {
          return Promise.reject(new Error('Activity write unavailable'));
        }
        const [userId, intervalSeconds] = values as [string, number];
        const user = users.find((entry) => entry.id === userId);
        const cutoff = Date.now() - intervalSeconds * 1000;
        if (
          user &&
          (user.last_seen_at === null || user.last_seen_at.getTime() < cutoff)
        ) {
          user.last_seen_at = new Date();
          activityUpdateWrites += 1;
          return Promise.resolve([{ affectedRows: 1 }, []]);
        }
        return Promise.resolve([{ affectedRows: 0 }, []]);
      }
      if (sql.startsWith('SELECT auth_sessions.user_id AS id')) {
        const [tokenHash] = values as [string];
        const session = sessions.find(
          (entry) =>
            entry.token_hash === tokenHash &&
            entry.expires_at.getTime() > Date.now(),
        );
        return Promise.resolve([
          session
            ? [
                {
                  id: session.user_id,
                  restriction_type: restrictedUserIds.has(session.user_id)
                    ? 'suspension'
                    : null,
                  restriction_expires_at: null,
                },
              ]
            : [],
          [],
        ]);
      }
      if (sql.startsWith('SELECT id, type, expires_at')) {
        const [userId] = values as [string];
        return Promise.resolve([
          restrictedUserIds.has(userId)
            ? [
                {
                  id: `restriction-${userId}`,
                  type: 'suspension',
                  expires_at: null,
                },
              ]
            : [],
          [],
        ]);
      }
      if (sql === INSERT_APP_CODE_SQL) {
        const [
          codeHash,
          userId,
          clientId,
          redirectUri,
          codeChallenge,
          ttlSeconds,
        ] = values as [string, string, string, string, string, number];
        appCodes.push({
          code_hash: codeHash,
          user_id: userId,
          client_id: clientId,
          redirect_uri: redirectUri,
          code_challenge: codeChallenge,
          used_at: null,
          expires_at: new Date(Date.now() + ttlSeconds * 1000),
        });
        return Promise.resolve([{ affectedRows: 1 }, []]);
      }
      if (sql.startsWith('SELECT session_id, user_id FROM auth_sessions')) {
        const [tokenHash] = values as [string];
        const session = sessions.find(
          (entry) => entry.token_hash === tokenHash,
        );
        return Promise.resolve([
          session
            ? [{ session_id: session.session_id, user_id: session.user_id }]
            : [],
          [],
        ]);
      }
      return Promise.reject(new Error(`Unexpected SQL query: ${sql}`));
    };
    const connectionExecute = (
      sql: string,
      values: unknown[],
    ): Promise<[unknown, unknown]> => {
      if (sql.startsWith('INSERT INTO auth_sessions')) {
        const [tokenHash, userId, expiresAt, sessionId] = values as [
          string,
          string,
          Date,
          string,
        ];
        sessions.push({
          token_hash: tokenHash,
          session_id: sessionId,
          user_id: userId,
          expires_at: expiresAt,
        });
        return Promise.resolve([{ affectedRows: 1 }, []]);
      }
      if (sql.startsWith('INSERT INTO auth_refresh_tokens')) {
        const [tokenHash, sessionId, userId, expiresAt] = values as [
          string,
          string,
          string,
          Date,
        ];
        refreshTokens.push({
          token_hash: tokenHash,
          session_id: sessionId,
          user_id: userId,
          expires_at: expiresAt,
          used_at: null,
          revoked_at: null,
        });
        return Promise.resolve([{ affectedRows: 1 }, []]);
      }
      if (sql.startsWith('SELECT session_id, user_id, expires_at')) {
        const [tokenHash] = values as [string];
        const token = refreshTokens.find(
          (entry) => entry.token_hash === tokenHash,
        );
        return Promise.resolve([token ? [token] : [], []]);
      }
      if (sql.startsWith('SELECT id, username, email, password_hash')) {
        const [userId] = values as [string];
        return Promise.resolve([
          users.filter(
            (entry) => entry.id === userId && passesDeletedFilter(sql, entry),
          ),
          [],
        ]);
      }
      if (sql.startsWith('UPDATE auth_refresh_tokens SET used_at')) {
        const [tokenHash] = values as [string];
        const token = refreshTokens.find(
          (entry) => entry.token_hash === tokenHash && entry.used_at === null,
        );
        if (token) {
          token.used_at = new Date();
        }
        return Promise.resolve([{ affectedRows: token ? 1 : 0 }, []]);
      }
      if (sql.startsWith('UPDATE auth_sessions SET token_hash')) {
        // The token, its expiry, the origin (migration 037), the session.
        const [tokenHash, expiresAt] = values as [string, Date];
        const sessionId = values.at(-1) as string;
        const session = sessions.find(
          (entry) => entry.session_id === sessionId,
        );
        if (session) {
          session.token_hash = tokenHash;
          session.expires_at = expiresAt;
        }
        return Promise.resolve([{ affectedRows: session ? 1 : 0 }, []]);
      }
      if (sql.startsWith('DELETE FROM auth_sessions WHERE session_id')) {
        const [sessionId] = values as [string];
        const previousLength = sessions.length;
        sessions = sessions.filter((entry) => entry.session_id !== sessionId);
        return Promise.resolve([
          { affectedRows: previousLength - sessions.length },
          [],
        ]);
      }
      if (sql.startsWith('DELETE FROM auth_sessions WHERE user_id')) {
        const [userId] = values as [string];
        const previousLength = sessions.length;
        sessions = sessions.filter((entry) => entry.user_id !== userId);
        return Promise.resolve([
          { affectedRows: previousLength - sessions.length },
          [],
        ]);
      }
      if (sql.startsWith('UPDATE auth_refresh_tokens SET revoked_at')) {
        const [id] = values as [string];
        const isUserQuery = sql.includes('WHERE user_id = ?');
        const affected = refreshTokens.filter((entry) => {
          const matches = isUserQuery
            ? entry.user_id === id
            : entry.session_id === id;
          if (matches && entry.revoked_at === null) {
            entry.revoked_at = new Date();
            return true;
          }
          return false;
        }).length;
        return Promise.resolve([{ affectedRows: affected }, []]);
      }
      if (sql.startsWith('SELECT token_hash FROM auth_refresh_tokens')) {
        return Promise.resolve([[], []]);
      }
      if (sql.startsWith('SELECT id, type, expires_at')) {
        return Promise.resolve([[], []]);
      }
      // Password change, through the real AuthService.
      if (sql === LOCK_PASSWORD_SQL) {
        const [userId] = values as [string];
        return Promise.resolve([
          users
            .filter(
              (entry) => entry.id === userId && passesDeletedFilter(sql, entry),
            )
            .map(({ id, password_hash }) => ({ id, password_hash })),
          [],
        ]);
      }
      if (sql === CHANGE_PASSWORD_SQL) {
        const [passwordHash, userId, oldPasswordHash] = values as string[];
        const user = users.find(
          (entry) =>
            entry.id === userId && entry.password_hash === oldPasswordHash,
        );
        if (user) {
          user.password_hash = passwordHash;
        }
        return Promise.resolve([{ affectedRows: user ? 1 : 0 }, []]);
      }
      // Password reset, through the real AuthService.
      if (sql === INVALIDATE_RESET_TOKENS_SQL) {
        const [userId] = values as [string];
        const live = resetTokens.filter(
          (row) => row.user_id === userId && row.used_at === null,
        );
        live.forEach((row) => {
          row.used_at = new Date();
        });
        return Promise.resolve([{ affectedRows: live.length }, []]);
      }
      if (sql === INSERT_RESET_TOKEN_SQL) {
        const [tokenHash, userId, ttl] = values as [string, string, number];
        resetTokens.push({
          token_hash: tokenHash,
          user_id: userId,
          expires_at: new Date(Date.now() + ttl * 1000),
          used_at: null,
        });
        return Promise.resolve([{ affectedRows: 1 }, []]);
      }
      if (sql === LOCK_RESET_TOKEN_SQL) {
        const [tokenHash] = values as [string];
        return Promise.resolve([
          resetTokens
            .filter((row) => row.token_hash === tokenHash)
            .map((row) => ({
              user_id: row.user_id,
              used_at: row.used_at,
              expired: row.expires_at.getTime() <= Date.now() ? 1 : 0,
            })),
          [],
        ]);
      }
      if (sql === RESET_PASSWORD_SQL) {
        const [passwordHash, userId] = values as [string, string];
        users.find((entry) => entry.id === userId)!.password_hash =
          passwordHash;
        return Promise.resolve([{ affectedRows: 1 }, []]);
      }
      if (sql === CONSUME_RESET_TOKEN_SQL) {
        const [tokenHash] = values as [string];
        const row = resetTokens.find(
          (entry) => entry.token_hash === tokenHash && entry.used_at === null,
        );
        if (row) {
          row.used_at = new Date();
        }
        return Promise.resolve([{ affectedRows: row ? 1 : 0 }, []]);
      }
      // Account deletion, through the real AccountDeletionService.
      if (sql === LOCK_ACCOUNT_SQL) {
        const [userId] = values as [string];
        return Promise.resolve([
          users
            .filter((entry) => entry.id === userId)
            .map((entry) => ({
              id: entry.id,
              password_hash: entry.password_hash,
              deleted_at: entry.deleted_at ?? null,
            })),
          [],
        ]);
      }
      if (sql === CREATED_COMMUNITY_SQL || sql === ACTIVE_ADMINS_SQL) {
        return Promise.resolve([[], []]);
      }
      if (sql === ANONYMISE_ACCOUNT_SQL) {
        const [username, email, passwordHash, userId] = values as string[];
        const user = users.find((entry) => entry.id === userId)!;
        Object.assign(user, {
          username,
          email,
          password_hash: passwordHash,
          last_seen_at: null,
          deleted_at: new Date(),
        });
        return Promise.resolve([{ affectedRows: 1 }, []]);
      }
      if (sql === LOCK_APP_CODE_SQL) {
        const [codeHash] = values as [string];
        return Promise.resolve([
          appCodes
            .filter((row) => row.code_hash === codeHash)
            .map((row) => ({
              ...row,
              expired: row.expires_at.getTime() <= Date.now() ? 1 : 0,
            })),
          [],
        ]);
      }
      if (sql === USE_APP_CODE_SQL) {
        const [codeHash] = values as [string];
        const row = appCodes.find(
          (entry) => entry.code_hash === codeHash && entry.used_at === null,
        );
        if (row) {
          row.used_at = new Date();
        }
        return Promise.resolve([{ affectedRows: row ? 1 : 0 }, []]);
      }
      if (sql === DELETE_APP_CODES_SQL) {
        const [userId] = values as [string];
        const before = appCodes.length;
        appCodes = appCodes.filter((row) => row.user_id !== userId);
        return Promise.resolve([
          { affectedRows: before - appCodes.length },
          [],
        ]);
      }
      if ((DELETE_PRIVATE_STATE_SQL as readonly string[]).includes(sql)) {
        if (sql.includes('password_reset_tokens')) {
          resetTokens = resetTokens.filter((row) => row.user_id !== values[0]);
        }
        return Promise.resolve([{ affectedRows: 0 }, []]);
      }
      return Promise.reject(new Error(`Unexpected transactional SQL: ${sql}`));
    };
    pool = {
      execute,
      getConnection: () =>
        Promise.resolve({
          execute: connectionExecute,
          beginTransaction: () => Promise.resolve(),
          commit: () => Promise.resolve(),
          rollback: () => Promise.resolve(),
          release: () => undefined,
        }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MYSQL_POOL)
      .useValue(pool)
      .overrideProvider(EmailTransport)
      .useValue({
        send: (message: OutboundMessage) => {
          sentEmails.push(message);
          return failEmail ? Promise.reject(failEmail) : Promise.resolve();
        },
      })
      // The rate-limit store the app uses (RedisModule provides one, the
      // memory store without Redis), counting in rateLimitBuckets so that
      // tests can empty the buckets or let a window run out. A fixed window:
      // every request counts, refused ones too, and the one past the limit
      // is refused until the window ends.
      .overrideProvider(RateLimiterStore)
      .useValue({
        incrementAndCheck: (
          bucketKey: string,
          limit: number,
          windowSeconds: number,
        ): Promise<RateLimitResult> => {
          const now = Date.now();
          let bucket = rateLimitBuckets.get(bucketKey);
          if (!bucket || bucket.windowStartedAt <= now - windowSeconds * 1000) {
            bucket = { requestCount: 0, windowStartedAt: now, windowSeconds };
            rateLimitBuckets.set(bucketKey, bucket);
          }
          bucket.requestCount += 1;
          const allowed = bucket.requestCount <= limit;
          const elapsedSeconds = Math.floor(
            (now - bucket.windowStartedAt) / 1000,
          );
          return Promise.resolve({
            allowed,
            currentCount: bucket.requestCount,
            remainingCount: Math.max(0, limit - bucket.requestCount),
            retryAfterSeconds: allowed
              ? null
              : Math.max(1, windowSeconds - elapsedSeconds),
          });
        },
      } satisfies RateLimiterStore)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    for (const [name, previous] of [
      ['AUTH_PASSWORD_FORGOT_IP_MAX', previousForgotIpMax],
      ['AUTH_PASSWORD_RESET_IP_MAX', previousResetIpMax],
    ] as const) {
      if (previous === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = previous;
      }
    }
    if (previousLoginIpMax === undefined) {
      delete process.env.AUTH_LOGIN_IP_MAX;
    } else {
      process.env.AUTH_LOGIN_IP_MAX = previousLoginIpMax;
    }
    if (previousPasswordChangeAccountMax === undefined) {
      delete process.env.AUTH_PASSWORD_CHANGE_ACCOUNT_MAX;
    } else {
      process.env.AUTH_PASSWORD_CHANGE_ACCOUNT_MAX =
        previousPasswordChangeAccountMax;
    }
    if (previousLoginIpWindow === undefined) {
      delete process.env.AUTH_LOGIN_IP_WINDOW_SECONDS;
    } else {
      process.env.AUTH_LOGIN_IP_WINDOW_SECONDS = previousLoginIpWindow;
    }
    if (previousActivityWriteInterval === undefined) {
      delete process.env.USER_ACTIVITY_WRITE_INTERVAL_SECONDS;
    } else {
      process.env.USER_ACTIVITY_WRITE_INTERVAL_SECONDS =
        previousActivityWriteInterval;
    }
  });

  it('registers a user and returns a bearer credential without password data', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'sample_user',
        email: 'SAMPLE@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const body = response.body as {
      accessToken: string;
      tokenType: string;
      expiresAt: string;
      refreshToken: string;
      refreshTokenExpiresAt: string;
      user: Record<string, unknown>;
    };

    expect(body).toMatchObject({
      accessToken: expect.any(String),
      tokenType: 'Bearer',
      expiresAt: expect.any(String),
      refreshToken: expect.any(String),
      refreshTokenExpiresAt: expect.any(String),
      user: {
        id: expect.any(String),
        username: 'sample_user',
      },
    });

    expect(Object.keys(body).sort()).toEqual(
      [
        'accessToken',
        'expiresAt',
        'refreshToken',
        'refreshTokenExpiresAt',
        'tokenType',
        'user',
      ].sort(),
    );
    expect(Object.keys(body.user).sort()).toEqual(['id', 'username']);
    expect(body).not.toHaveProperty('email');
    expect(body.user).not.toHaveProperty('password');
    expect(body.user).not.toHaveProperty('password_hash');
    expect(users[0].password_hash).not.toBe('correct-horse-battery');
  });

  it('updates activity once per interval for authenticated requests only', async () => {
    const registration = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'activity_user',
        email: 'activity@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const firstToken = (registration.body as { accessToken: string })
      .accessToken;
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        identifier: 'activity_user',
        password: 'correct-horse-battery',
      })
      .expect(200);
    const secondToken = (login.body as { accessToken: string }).accessToken;

    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${firstToken}`)
      .expect(204);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${secondToken}`)
      .expect(204);

    expect(activityUpdateAttempts).toBe(2);
    expect(activityUpdateWrites).toBe(1);
    expect(users[0].last_seen_at).toBeInstanceOf(Date);
  });

  it('does not attribute public profile requests or invalid tokens as activity', async () => {
    users.push({
      id: 'public-user',
      username: 'public_user',
      email: 'public@example.com',
      password_hash: 'unused',
      created_at: new Date(),
      last_seen_at: null,
    });

    await request(app.getHttpServer())
      .get('/users/public_user')
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ username: 'public_user' }),
      );
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', 'Bearer invalid-token')
      .expect(401);

    expect(activityUpdateAttempts).toBe(0);
    expect(users[0].last_seen_at).toBeNull();
  });

  it('keeps an authenticated request successful when activity telemetry fails', async () => {
    const registration = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'telemetry_user',
        email: 'telemetry@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const accessToken = (registration.body as { accessToken: string })
      .accessToken;
    throwOnActivityUpdate = true;

    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(204);

    expect(activityUpdateAttempts).toBe(1);
    expect(users[0].last_seen_at).toBeNull();
  });

  it('rejects a role supplied during registration before inserting a user', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'privileged_user',
        email: 'privileged@example.com',
        password: 'correct-horse-battery',
        role: 'admin',
      })
      .expect(400);

    expect(userInsertCount).toBe(0);
    expect(users).toHaveLength(0);
  });

  it('rejects a role supplied during login', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        identifier: 'sample_user',
        password: 'correct-horse-battery',
        role: 'admin',
      })
      .expect(400);

    expect(userInsertCount).toBe(0);
  });

  it('rejects invalid input and duplicate username or email', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ username: 'x', email: 'not-an-email', password: 'short' })
      .expect(400);

    const registration = {
      username: 'sample_user',
      email: 'sample@example.com',
      password: 'correct-horse-battery',
    };
    await request(app.getHttpServer())
      .post('/auth/register')
      .send(registration)
      .expect(201);
    const duplicateUsername = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ ...registration, username: 'another_user' })
      .expect(409);
    const duplicateEmail = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ ...registration, email: 'another@example.com' })
      .expect(409);
    expect(duplicateUsername.body).toEqual(duplicateEmail.body);
    expect(JSON.stringify(duplicateUsername.body)).not.toContain(
      'sample@example.com',
    );
  });

  it('returns the same generic error for unknown accounts and incorrect passwords', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'sample_user',
        email: 'sample@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);

    const wrongPassword = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        identifier: 'sample@example.com',
        password: 'incorrect-password',
      })
      .expect(401);
    const unknownUser = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        identifier: 'unknown@example.com',
        password: 'incorrect-password',
      })
      .expect(401);
    expect(unknownUser.body).toEqual(wrongPassword.body);
    expect(JSON.stringify(wrongPassword.body)).not.toContain(
      'incorrect-password',
    );
    expect(JSON.stringify(wrongPassword.body)).not.toContain(
      'sample@example.com',
    );
    expect(JSON.stringify(unknownUser.body)).not.toContain(
      'incorrect-password',
    );
  });

  it('invalidates the current bearer credential on logout', async () => {
    const registration = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'sample_user',
        email: 'sample@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const registrationBody = registration.body as { accessToken: string };
    const authorization = `Bearer ${registrationBody.accessToken}`;

    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', authorization)
      .expect(204);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', authorization)
      .expect(401);
    expect(refreshTokens[0].revoked_at).not.toBeNull();
  });

  it('rotates access and refresh credentials and rejects the old access token', async () => {
    const registration = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'sample_user',
        email: 'sample@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const original = registration.body as {
      accessToken: string;
      refreshToken: string;
    };

    const rotated = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: original.refreshToken })
      .expect(200);
    const rotatedBody = rotated.body as {
      accessToken: string;
      refreshToken: string;
    };
    expect(rotatedBody.accessToken).not.toBe(original.accessToken);
    expect(rotatedBody.refreshToken).not.toBe(original.refreshToken);
    expect(refreshTokens[0].used_at).not.toBeNull();

    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${original.accessToken}`)
      .expect(401);
  });

  it('revokes a token family when an old refresh token is replayed', async () => {
    const registration = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'sample_user',
        email: 'sample@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const original = registration.body as {
      accessToken: string;
      refreshToken: string;
    };
    const rotated = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: original.refreshToken })
      .expect(200);
    const rotatedBody = rotated.body as {
      accessToken: string;
      refreshToken: string;
    };

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: original.refreshToken })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: rotatedBody.refreshToken })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${rotatedBody.accessToken}`)
      .expect(401);
    expect(refreshTokens.every((token) => token.revoked_at !== null)).toBe(
      true,
    );
  });

  it('rejects expired refresh tokens', async () => {
    const registration = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'sample_user',
        email: 'sample@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const registrationBody = registration.body as { refreshToken: string };
    refreshTokens[0].expires_at = new Date(Date.now() - 1000);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: registrationBody.refreshToken })
      .expect(401);
  });

  it('revokes every user session on logout-all', async () => {
    const register = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'sample_user',
        email: 'sample@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const registerBody = register.body as { accessToken: string };
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        identifier: 'sample_user',
        password: 'correct-horse-battery',
      })
      .expect(200);
    const loginBody = login.body as { accessToken: string };
    expect(login.body).not.toHaveProperty('user.email');
    expect(login.body).not.toHaveProperty('user.createdAt');
    expect(login.body).not.toHaveProperty('user.password_hash');

    await request(app.getHttpServer())
      .post('/auth/logout-all')
      .set('Authorization', `Bearer ${registerBody.accessToken}`)
      .expect(204);

    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${loginBody.accessToken}`)
      .expect(401);
    expect(refreshTokens.every((token) => token.revoked_at !== null)).toBe(
      true,
    );
  });

  it('returns 429 with Retry-After and ignores untrusted forwarded IP headers', async () => {
    for (const forwardedIp of ['198.51.100.1', '198.51.100.2']) {
      await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Forwarded-For', forwardedIp)
        .send({
          identifier: 'unknown@example.com',
          password: 'incorrect-password',
        })
        .expect(401);
    }

    const limited = await request(app.getHttpServer())
      .post('/auth/login')
      .set('X-Forwarded-For', '198.51.100.3')
      .send({
        identifier: 'unknown@example.com',
        password: 'incorrect-password',
      })
      .expect(429);

    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    const responseBody = limited.body as { message: string };
    expect(responseBody.message).toBe('Too many requests');

    for (const bucket of rateLimitBuckets.values()) {
      bucket.windowStartedAt = Date.now() - (bucket.windowSeconds + 1) * 1000;
    }
    await request(app.getHttpServer())
      .post('/auth/login')
      .set('X-Forwarded-For', '198.51.100.4')
      .send({
        identifier: 'unknown@example.com',
        password: 'incorrect-password',
      })
      .expect(401);
  });

  it('does not let cross-IP wrong-password bursts lock out a valid login while retaining IP brute-force limits', async () => {
    const previousAccountMax = process.env.AUTH_LOGIN_ACCOUNT_MAX;
    const previousAccountWindow = process.env.AUTH_LOGIN_ACCOUNT_WINDOW_SECONDS;
    const previousIpMax = process.env.AUTH_LOGIN_IP_MAX;
    const previousIpWindow = process.env.AUTH_LOGIN_IP_WINDOW_SECONDS;
    let trustedApp: NestExpressApplication | undefined;

    process.env.AUTH_LOGIN_ACCOUNT_MAX = '2';
    process.env.AUTH_LOGIN_ACCOUNT_WINDOW_SECONDS = '60';
    process.env.AUTH_LOGIN_IP_MAX = '4';
    process.env.AUTH_LOGIN_IP_WINDOW_SECONDS = '60';

    try {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(MYSQL_POOL)
        .useValue(pool)
        .overrideProvider(EmailTransport)
        .useValue({
          send: (message: OutboundMessage) => {
            sentEmails.push(message);
            return Promise.resolve();
          },
        })
        .overrideProvider(RateLimiterStore)
        .useValue(new MemoryRateLimiterStore())
        .compile();

      trustedApp =
        moduleFixture.createNestApplication<NestExpressApplication>();
      // Trust a single hop in this test-only app so X-Forwarded-For exercises distinct client IPs.
      trustedApp.set('trust proxy', 1);
      trustedApp.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
        }),
      );
      await trustedApp.init();

      const http = trustedApp.getHttpServer() as App;
      const password = 'correct-horse-battery';
      await request(http)
        .post('/auth/register')
        .set('X-Forwarded-For', '203.0.113.1')
        .send({
          username: 'victim_user',
          email: 'victim@example.com',
          password,
        })
        .expect(201);

      for (let attempt = 0; attempt < 2; attempt += 1) {
        await request(http)
          .post('/auth/login')
          .set('X-Forwarded-For', '198.51.100.10')
          .send({ identifier: 'victim_user', password: 'incorrect-password' })
          .expect(401);
      }

      const sameIpBlocked = await request(http)
        .post('/auth/login')
        .set('X-Forwarded-For', '198.51.100.10')
        .send({ identifier: ' VICTIM_USER ', password })
        .expect(429);
      expect(Number(sameIpBlocked.headers['retry-after'])).toBeGreaterThan(0);

      for (let attempt = 0; attempt < 2; attempt += 1) {
        await request(http)
          .post('/auth/login')
          .set('X-Forwarded-For', '198.51.100.11')
          .send({ identifier: 'victim_user', password: 'incorrect-password' })
          .expect(401);
      }

      const victimLogin = await request(http)
        .post('/auth/login')
        .set('X-Forwarded-For', '203.0.113.50')
        .send({ identifier: 'victim_user', password })
        .expect(200);
      expect(victimLogin.body).toMatchObject({
        tokenType: 'Bearer',
        user: { username: 'victim_user' },
      });

      for (let index = 0; index < 4; index += 1) {
        await request(http)
          .post('/auth/login')
          .set('X-Forwarded-For', '198.51.100.12')
          .send({
            identifier: `spray_${index}@example.com`,
            password: 'incorrect-password',
          })
          .expect(401);
      }
      const sprayBlocked = await request(http)
        .post('/auth/login')
        .set('X-Forwarded-For', '198.51.100.12')
        .send({
          identifier: 'spray_4@example.com',
          password: 'incorrect-password',
        })
        .expect(429);
      expect(Number(sprayBlocked.headers['retry-after'])).toBeGreaterThan(0);
    } finally {
      await trustedApp?.close();
      for (const [name, previous] of [
        ['AUTH_LOGIN_ACCOUNT_MAX', previousAccountMax],
        ['AUTH_LOGIN_ACCOUNT_WINDOW_SECONDS', previousAccountWindow],
        ['AUTH_LOGIN_IP_MAX', previousIpMax],
        ['AUTH_LOGIN_IP_WINDOW_SECONDS', previousIpWindow],
      ] as const) {
        if (previous === undefined) {
          delete process.env[name];
        } else {
          process.env[name] = previous;
        }
      }
    }
  });

  it('refuses login, refresh and every issued token after account deletion', async () => {
    const register = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'leaving_user',
        email: 'leaving@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const registerBody = register.body as {
      accessToken: string;
      refreshToken: string;
    };
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ identifier: 'leaving_user', password: 'correct-horse-battery' })
      .expect(200);
    const loginBody = login.body as { accessToken: string };

    await request(app.getHttpServer())
      .delete('/users/me')
      .set('Authorization', `Bearer ${registerBody.accessToken}`)
      .send({ password: 'wrong-horse-battery' })
      .expect(401);
    expect(users[0].deleted_at ?? null).toBeNull();

    await request(app.getHttpServer())
      .delete('/users/me')
      .set('Authorization', `Bearer ${loginBody.accessToken}`)
      .send({ password: 'correct-horse-battery' })
      .expect(204);
    expect(users[0]).toMatchObject({
      username: `deleted_${users[0].id}`,
      email: `deleted_${users[0].id}@invalid`,
      password_hash: 'deleted',
    });

    // Both sessions, including the one that did not make the request.
    for (const token of [registerBody.accessToken, loginBody.accessToken]) {
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: registerBody.refreshToken })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ identifier: 'leaving_user', password: 'correct-horse-battery' })
      .expect(401);
    expect(refreshTokens.every((token) => token.revoked_at !== null)).toBe(
      true,
    );
  });

  it('refuses login and refresh for a deleted account even if a credential matched', async () => {
    const register = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        username: 'ghost_user',
        email: 'ghost@example.com',
        password: 'correct-horse-battery',
      })
      .expect(201);
    const { refreshToken } = register.body as { refreshToken: string };
    // Deleted without revocation or anonymisation: only the predicate stands
    // between this row and a session.
    users[0].deleted_at = new Date();

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ identifier: 'ghost_user', password: 'correct-horse-battery' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken })
      .expect(401);
  });

  describe('refresh token cookie', () => {
    const COOKIE = { refreshTokenDelivery: 'cookie' };
    const credentials = {
      username: 'browser_user',
      email: 'browser@example.com',
      password: 'correct-horse-battery',
    };
    const CLEARED =
      'refresh_token=; Path=/api/auth; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Strict';

    const setCookies = (response: request.Response) =>
      (response.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
    const tokenIn = (response: request.Response) =>
      /^refresh_token=([\w-]{43});/.exec(setCookies(response)[0])![1];

    // A fetch of the web client. Supertest keeps no cookies, so each test
    // says which one the browser would send.
    const browserPost = (path: string, token?: string) => {
      const call = request(app.getHttpServer())
        .post(path)
        .set('Sec-Fetch-Site', 'same-origin');
      return token ? call.set('Cookie', `refresh_token=${token}`) : call;
    };

    const signUp = async () => {
      const response = await browserPost('/auth/register')
        .send({ ...credentials, ...COOKIE })
        .expect(201);
      const { accessToken } = response.body as { accessToken: string };
      return {
        response,
        token: tokenIn(response),
        authorization: `Bearer ${accessToken}`,
      };
    };

    it('delivers the token of register, login and refresh only in the cookie', async () => {
      const { response: registered, token } = await signUp();
      const loggedIn = await browserPost('/auth/login')
        .send({
          identifier: credentials.username,
          password: credentials.password,
          ...COOKIE,
        })
        .expect(200);
      const refreshed = await browserPost('/auth/refresh', token)
        .send(COOKIE)
        .expect(200);

      for (const response of [registered, loggedIn, refreshed]) {
        const body = response.body as { refreshTokenExpiresAt: string };
        const expires = new Date(body.refreshTokenExpiresAt).toUTCString();
        expect(setCookies(response)).toEqual([
          `refresh_token=${tokenIn(response)}; Path=/api/auth; Expires=${expires}; HttpOnly; Secure; SameSite=Strict`,
        ]);
        expect(body).not.toHaveProperty('refreshToken');
        expect(response.text).not.toContain(tokenIn(response));
        expect(body).toHaveProperty('accessToken');
      }
      expect(tokenIn(refreshed)).not.toBe(token);
    });

    it('revokes the session and clears the cookie when a rotated token is reused', async () => {
      const { token } = await signUp();
      const rotated = await browserPost('/auth/refresh', token)
        .send(COOKIE)
        .expect(200);

      const reused = await browserPost('/auth/refresh', token)
        .send(COOKIE)
        .expect(401);
      expect(setCookies(reused)).toEqual([CLEARED]);
      await browserPost('/auth/refresh', tokenIn(rotated))
        .send(COOKIE)
        .expect(401);
      expect(sessions).toHaveLength(0);
    });

    it('clears the cookie for an unknown or expired token', async () => {
      const unknown = await browserPost('/auth/refresh', 'made-up')
        .send(COOKIE)
        .expect(401);
      expect(setCookies(unknown)).toEqual([CLEARED]);

      const { token } = await signUp();
      refreshTokens[0].expires_at = new Date(Date.now() - 1000);
      const expired = await browserPost('/auth/refresh', token)
        .send(COOKIE)
        .expect(401);
      expect(setCookies(expired)).toEqual([CLEARED]);
    });

    it('answers 401 without a cookie', async () => {
      await browserPost('/auth/refresh').send(COOKIE).expect(401);
    });

    it('never takes the token from the cookie unless the cookie mode is selected', async () => {
      const { token } = await signUp();
      for (const body of [{}, { refreshTokenDelivery: 'body' }]) {
        const response = await browserPost('/auth/refresh', token)
          .send(body)
          .expect(400);
        expect(setCookies(response)).toEqual([]);
      }
      await browserPost('/auth/refresh', token).expect(400);
      await browserPost('/auth/refresh', token)
        .send({ ...COOKIE, refreshToken: token })
        .expect(400);
      expect(refreshTokens[0].used_at).toBeNull();
    });

    it('refuses a misspelled mode instead of falling back to the body', async () => {
      for (const mode of [
        { refreshTokenDelivery: 'Cookie' },
        { refreshTokenDelivery: null },
        { refreshDelivery: 'cookie' },
      ]) {
        await browserPost('/auth/register')
          .send({ ...credentials, ...mode })
          .expect(400);
      }
      expect(users).toHaveLength(0);
    });

    it.each<[string, Record<string, string>]>([
      ['another site', { 'Sec-Fetch-Site': 'cross-site' }],
      ['a sibling subdomain', { 'Sec-Fetch-Site': 'same-site' }],
      ['a foreign Origin', { Origin: 'https://evil.example' }],
      ['an opaque Origin', { Origin: 'null' }],
      ['no browser', {}],
    ])('rejects cookie requests from %s', async (_name, headers) => {
      const { token } = await signUp();
      for (const [path, body] of [
        ['/auth/refresh', {}],
        ['/auth/register', { ...credentials, username: 'second_user' }],
        [
          '/auth/login',
          {
            identifier: credentials.username,
            password: credentials.password,
          },
        ],
      ] as const) {
        const response = await request(app.getHttpServer())
          .post(path)
          .set('Cookie', `refresh_token=${token}`)
          .set(headers)
          .send({ ...body, ...COOKIE })
          .expect(403);
        expect(setCookies(response)).toEqual([]);
      }
      expect(users).toHaveLength(1);
      expect(refreshTokens).toHaveLength(1);
      expect(refreshTokens[0].used_at).toBeNull();
    });

    it('accepts a matching Origin from a browser without Sec-Fetch-Site', async () => {
      const { token } = await signUp();
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Host', 'community.example:8080')
        .set('Origin', 'http://community.example:8080')
        .set('Cookie', `refresh_token=${token}`)
        .send(COOKIE)
        .expect(200);
    });

    it.each(['/auth/logout', '/auth/logout-all'])(
      'clears the cookie on %s',
      async (path) => {
        const { token, authorization } = await signUp();
        const response = await browserPost(path, token)
          .set('Authorization', authorization)
          .expect(204);
        expect(setCookies(response)).toEqual([CLEARED]);
        await browserPost('/auth/refresh', token).send(COOKIE).expect(401);
      },
    );

    it('clears the cookie on a password change, not on a refused one', async () => {
      const { token, authorization } = await signUp();
      const change = (current: string) =>
        browserPost('/auth/password/change', token)
          .set('Authorization', authorization)
          .send({
            current_password: current,
            new_password: 'next-horse-battery-staple',
          });
      const refused = await change('wrong-horse-battery').expect(401);
      expect(setCookies(refused)).toEqual([]);
      const changed = await change(credentials.password).expect(204);
      expect(setCookies(changed)).toEqual([CLEARED]);
    });

    it('clears the cookie on a password reset', async () => {
      const { token } = await signUp();
      const resetToken = randomBytes(32).toString('base64url');
      resetTokens.push({
        token_hash: createHash('sha256').update(resetToken).digest('hex'),
        user_id: users[0].id,
        expires_at: new Date(Date.now() + 60_000),
        used_at: null,
      });
      const response = await browserPost('/auth/password/reset', token)
        .send({ token: resetToken, new_password: 'next-horse-battery-staple' })
        .expect(204);
      expect(setCookies(response)).toEqual([CLEARED]);
    });

    it('clears the cookie when the current session is ended, not for another one', async () => {
      const { token, authorization } = await signUp();
      await browserPost('/auth/login')
        .send({
          identifier: credentials.username,
          password: credentials.password,
        })
        .expect(200);
      const [current, other] = sessions.map(({ session_id }) => session_id);
      const end = (id: string) =>
        request(app.getHttpServer())
          .delete(`/auth/sessions/${id}`)
          .set('Authorization', authorization)
          .set('Cookie', `refresh_token=${token}`)
          .expect(204);

      expect(setCookies(await end(other))).toEqual([]);
      expect(setCookies(await end(current))).toEqual([CLEARED]);
    });

    // The browser does not send the cookie here: it is limited to /api/auth.
    it('clears the cookie on account deletion', async () => {
      const { authorization } = await signUp();
      const response = await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', authorization)
        .send({ password: credentials.password })
        .expect(204);
      expect(setCookies(response)).toEqual([CLEARED]);
    });

    it('is no credential for any other route', async () => {
      const { token } = await signUp();
      for (const path of ['/auth/logout', '/auth/logout-all']) {
        await browserPost(path, token).expect(401);
      }
      await request(app.getHttpServer())
        .get('/users/me')
        .set('Cookie', `refresh_token=${token}`)
        .expect(401);
    });

    it('sets no cookie in the JSON flow', async () => {
      const registered = await request(app.getHttpServer())
        .post('/auth/register')
        .send(credentials)
        .expect(201);
      const { refreshToken } = registered.body as { refreshToken: string };
      const refreshed = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(200);
      const { accessToken } = refreshed.body as { accessToken: string };
      const loggedOut = await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(204);
      for (const response of [registered, refreshed, loggedOut]) {
        expect(setCookies(response)).toEqual([]);
      }
    });
  });

  describe('POST /auth/password/change', () => {
    const CURRENT = 'correct-horse-battery';
    const NEXT = 'brand-new-horse-battery';
    const responses: string[] = [];

    const register = async (username = 'changing_user') => {
      const response = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ username, email: `${username}@example.com`, password: CURRENT })
        .expect(201);
      responses.push(response.text);
      return response.body as { accessToken: string; refreshToken: string };
    };
    const change = async (
      accessToken: string | undefined,
      body: object,
      expected: number,
    ) => {
      const pending = request(app.getHttpServer()).post(
        '/auth/password/change',
      );
      if (accessToken) {
        void pending.set('Authorization', `Bearer ${accessToken}`);
      }
      const response = await pending.send(body).expect(expected);
      responses.push(response.text);
      return response;
    };
    const login = async (password: string, expected: number) => {
      // This suite caps login at two per IP; these tests count changes, not
      // logins, so each login starts from empty buckets.
      rateLimitBuckets.clear();
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ identifier: 'changing_user', password })
        .expect(expected);
      responses.push(response.text);
      return response.body as { accessToken: string };
    };

    beforeEach(() => {
      responses.length = 0;
    });

    // No response, successful or not, may carry a password or a hash.
    afterEach(() => {
      const serialised = responses.join('\n');
      for (const secret of [CURRENT, NEXT, '$argon2id$', 'password_hash']) {
        expect(serialised).not.toContain(secret);
      }
      for (const user of users) {
        expect(serialised).not.toContain(user.password_hash);
      }
    });

    it('changes the password, revokes every session, and requires the new password', async () => {
      const first = await register();
      const second = await login(CURRENT, 200);
      const previousHash = users[0].password_hash;

      const response = await change(
        first.accessToken,
        { current_password: CURRENT, new_password: NEXT },
        204,
      );

      expect(response.text).toBe('');
      expect(users[0].password_hash).not.toBe(previousHash);
      expect(users[0].password_hash).toMatch(
        /^\$argon2id\$v=19\$m=19456,p=1,t=2\$/,
      );
      // The caller's own credentials as well as the other session's.
      for (const token of [first.accessToken, second.accessToken]) {
        await request(app.getHttpServer())
          .post('/auth/logout')
          .set('Authorization', `Bearer ${token}`)
          .expect(401);
      }
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(401);
      expect(sessions).toEqual([]);
      expect(refreshTokens.every((token) => token.revoked_at !== null)).toBe(
        true,
      );

      await login(CURRENT, 401);
      await login(NEXT, 200);
    });

    it('invalidates outstanding password-reset tokens when the password changes', async () => {
      const { accessToken } = await register();
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email: 'changing_user@example.com' })
        .expect(200);
      for (let turn = 0; turn < 10; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      const token = /[A-Za-z0-9_-]{43}/.exec(sentEmails.at(-1)!.text)![0];

      await change(
        accessToken,
        { current_password: CURRENT, new_password: NEXT },
        204,
      );

      await request(app.getHttpServer())
        .post('/auth/password/reset')
        .send({ token, new_password: 'hijacked-horse-battery' })
        .expect(400);
      expect(resetTokens.every((row) => row.used_at !== null)).toBe(true);
      await login(NEXT, 200);
    });

    it('returns 401 for a wrong current password and writes nothing', async () => {
      const { accessToken } = await register();
      const previousHash = users[0].password_hash;

      await change(
        accessToken,
        { current_password: 'wrong-horse-battery', new_password: NEXT },
        401,
      );

      expect(users[0].password_hash).toBe(previousHash);
      expect(sessions).toHaveLength(1);
      await login(CURRENT, 200);
    });

    it('returns 401 without a valid bearer token', async () => {
      await register();
      const previousHash = users[0].password_hash;
      const body = { current_password: CURRENT, new_password: NEXT };

      await change(undefined, body, 401);
      await change('not-a-real-token', body, 401);
      expect(users[0].password_hash).toBe(previousHash);
    });

    it.each([
      [
        'the same password',
        { current_password: CURRENT, new_password: CURRENT },
      ],
      ['a missing current_password', { new_password: NEXT }],
      ['a missing new_password', { current_password: CURRENT }],
      ['an empty body', {}],
      [
        'an 11-character new_password',
        { current_password: CURRENT, new_password: 'p'.repeat(11) },
      ],
      [
        'a 129-character new_password',
        { current_password: CURRENT, new_password: 'p'.repeat(129) },
      ],
      [
        'an 11-character current_password',
        { current_password: 'p'.repeat(11), new_password: NEXT },
      ],
      [
        'a 129-character current_password',
        { current_password: 'p'.repeat(129), new_password: NEXT },
      ],
      [
        'a non-string new_password',
        { current_password: CURRENT, new_password: 123456789012 },
      ],
      [
        'a non-string current_password',
        { current_password: [CURRENT], new_password: NEXT },
      ],
      [
        'an unknown property naming a user',
        {
          current_password: CURRENT,
          new_password: NEXT,
          user_id: 'other-user',
        },
      ],
    ])('returns 400 for %s and writes nothing', async (_case, body) => {
      const { accessToken } = await register();
      const previousHash = users[0].password_hash;

      await change(accessToken, body, 400);

      expect(users[0].password_hash).toBe(previousHash);
      expect(sessions).toHaveLength(1);
    });

    it('lets a suspended or banned account change its password', async () => {
      const { accessToken } = await register();
      restrictedUserIds.add(users[0].id);

      await change(
        accessToken,
        { current_password: CURRENT, new_password: NEXT },
        204,
      );

      await expect(argon2Verify(users[0].password_hash, NEXT)).resolves.toBe(
        true,
      );
      expect(sessions).toEqual([]);
    });

    it('accepts a legacy scrypt hash and stores Argon2id afterwards', async () => {
      const { accessToken } = await register();
      users[0].password_hash = await legacyScryptHash(CURRENT);

      await change(
        accessToken,
        { current_password: CURRENT, new_password: NEXT },
        204,
      );

      expect(users[0].password_hash).toMatch(/^\$argon2id\$/);
      await login(NEXT, 200);
    });

    it('lets exactly one of two concurrent changes succeed', async () => {
      const first = await register();
      const second = await login(CURRENT, 200);
      const attempts = [
        [first.accessToken, 'first-new-horse-battery'],
        [second.accessToken, 'second-new-horse-battery'],
      ];

      const results = await Promise.all(
        attempts.map(([token, password]) =>
          request(app.getHttpServer())
            .post('/auth/password/change')
            .set('Authorization', `Bearer ${token}`)
            .send({ current_password: CURRENT, new_password: password }),
        ),
      );
      responses.push(...results.map((response) => response.text));

      const statuses = results.map((response) => response.status);
      expect(statuses.filter((status) => status === 204)).toHaveLength(1);
      for (const status of statuses) {
        expect([204, 401, 409]).toContain(status);
      }
      // The stored hash is the winner's, never an unknown password.
      const winner = attempts[statuses.indexOf(204)][1];
      await login(winner, 200);
    });

    it('returns 429 with Retry-After once the account bucket is exhausted', async () => {
      const { accessToken } = await register();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await change(
          accessToken,
          { current_password: 'wrong-horse-battery', new_password: NEXT },
          401,
        );
      }

      const limited = await change(
        accessToken,
        { current_password: CURRENT, new_password: NEXT },
        429,
      );

      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      expect((limited.body as { message: string }).message).toBe(
        'Too many requests',
      );
      await login(CURRENT, 200);
    });
  });

  describe('password reset', () => {
    const OLD = 'correct-horse-battery';
    const NEXT = 'brand-new-horse-battery';
    const ADDRESS = 'resetting_user@example.com';

    const server = () => request(app.getHttpServer());
    const register = async () => {
      const response = await server()
        .post('/auth/register')
        .send({ username: 'resetting_user', email: ADDRESS, password: OLD })
        .expect(201);
      return response.body as { accessToken: string; refreshToken: string };
    };
    const settle = async () => {
      for (let turn = 0; turn < 10; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    const forgot = async (email = ADDRESS) => {
      const response = await server()
        .post('/auth/password/forgot')
        .send({ email });
      await settle();
      return response;
    };
    const tokenFrom = (message: OutboundMessage) =>
      /[A-Za-z0-9_-]{43}/.exec(message.text)![0];
    const requestToken = async () => {
      await forgot().then((response) => expect(response.status).toBe(200));
      return tokenFrom(sentEmails.at(-1)!);
    };
    const reset = (token: string, newPassword = NEXT) =>
      server()
        .post('/auth/password/reset')
        .send({ token, new_password: newPassword });
    const login = (password: string) =>
      server()
        .post('/auth/login')
        .send({ identifier: 'resetting_user', password });
    const hashOf = (token: string) =>
      createHash('sha256').update(token).digest('hex');

    describe('POST /auth/password/forgot', () => {
      // The test that matters most: nothing may vary with the address.
      it('answers byte-identically for known, unknown, restricted and deleted addresses, and when sending fails', async () => {
        await register();
        users.push(
          {
            id: 'restricted-id',
            username: 'restricted_user',
            email: 'restricted@example.com',
            password_hash: 'x',
            created_at: new Date(),
            last_seen_at: null,
          },
          {
            id: 'deleted-id',
            username: 'deleted_user',
            email: 'deleted@example.com',
            password_hash: 'x',
            created_at: new Date(),
            last_seen_at: null,
            deleted_at: new Date(),
          },
        );
        restrictedUserIds.add('restricted-id');

        const answers = [
          await forgot(ADDRESS),
          await forgot('nobody@example.com'),
          await forgot('restricted@example.com'),
          await forgot('deleted@example.com'),
        ];
        failEmail = new Error('smtp down');
        answers.push(await forgot('second_address@example.com'));
        users.push({
          id: 'failing-id',
          username: 'failing_user',
          email: 'failing@example.com',
          password_hash: 'x',
          created_at: new Date(),
          last_seen_at: null,
        });
        answers.push(await forgot('failing@example.com'));

        for (const answer of answers) {
          expect(answer.status).toBe(200);
          expect(answer.text).toBe(answers[0].text);
          expect(answer.headers['content-type']).toBe(
            answers[0].headers['content-type'],
          );
          expect(answer.headers['content-length']).toBe(
            answers[0].headers['content-length'],
          );
        }
        expect(answers[0].body).toEqual({ message: PASSWORD_FORGOT_MESSAGE });
      });

      it('stores one hash of a token that appears only in the email', async () => {
        await register();
        const logs = (
          ['log', 'warn', 'error', 'debug', 'verbose'] as const
        ).map((level) => jest.spyOn(Logger.prototype, level));
        const response = await forgot();

        expect(sentEmails).toHaveLength(1);
        expect(sentEmails[0].to).toBe(ADDRESS);
        const token = tokenFrom(sentEmails[0]);
        expect(resetTokens.map((row) => row.token_hash)).toEqual([
          hashOf(token),
        ]);
        expect(response.text).not.toContain(token);
        expect(JSON.stringify(response.headers)).not.toContain(token);
        expect(
          JSON.stringify(logs.flatMap((spy) => spy.mock.calls as unknown[])),
        ).not.toContain(token);
        logs.forEach((spy) => spy.mockRestore());
      });

      it('makes an earlier link stop working', async () => {
        await register();
        const first = await requestToken();
        const second = await requestToken();
        await reset(first).expect(400);
        await reset(second).expect(204);
      });

      it('inserts nothing and sends nothing for an unknown address', async () => {
        await forgot('nobody@example.com');
        expect(resetTokens).toEqual([]);
        expect(sentEmails).toEqual([]);
      });

      it('logs a rejected send without the body or token', async () => {
        await register();
        failEmail = new Error('smtp down');
        const warn = jest.spyOn(Logger.prototype, 'warn');
        const response = await forgot();

        expect(response.status).toBe(200);
        const token = tokenFrom(sentEmails[0]);
        const output = JSON.stringify(warn.mock.calls);
        expect(output).toContain('Password reset email could not be sent');
        expect(output).not.toContain(token);
        expect(output).not.toContain(sentEmails[0].text);
        warn.mockRestore();
      });

      it.each([
        [{}],
        [{ email: 'not-an-email' }],
        [{ email: 42 }],
        [{ email: ADDRESS, unexpected: true }],
      ])('rejects %j with 400, sending nothing', async (body) => {
        await server().post('/auth/password/forgot').send(body).expect(400);
        expect(sentEmails).toEqual([]);
      });

      it('answers 429 with Retry-After past the per-address bucket, keyed case-insensitively', async () => {
        const send = (email: string) =>
          server().post('/auth/password/forgot').send({ email });
        await send('limited@example.com').expect(200);
        await send('LIMITED@example.com').expect(200);
        await send('limited@EXAMPLE.com').expect(200);
        const limited = await send('Limited@example.com').expect(429);
        expect(limited.headers['retry-after']).toMatch(/^\d+$/);
      });

      it('answers 429 with Retry-After past the per-IP bucket', async () => {
        for (let index = 0; index < FORGOT_IP_MAX; index += 1) {
          await server()
            .post('/auth/password/forgot')
            .send({ email: `address${index}@example.com` })
            .expect(200);
        }
        const limited = await server()
          .post('/auth/password/forgot')
          .send({ email: 'one-more@example.com' })
          .expect(429);
        expect(limited.headers['retry-after']).toMatch(/^\d+$/);
      });
    });

    describe('POST /auth/password/reset', () => {
      it('round-trips forgot, reset and login: new password in, old password out', async () => {
        await register();
        const previous = users[0].password_hash;
        const token = await requestToken();

        const response = await reset(token).expect(204);
        expect(response.text).toBe('');
        expect(users[0].password_hash).not.toBe(previous);
        expect(users[0].password_hash).toMatch(/^\$argon2id\$/);
        await expect(argon2Verify(users[0].password_hash, NEXT)).resolves.toBe(
          true,
        );
        expect(resetTokens[0].used_at).toBeInstanceOf(Date);

        await login(OLD).expect(401);
        await login(NEXT).expect(200);
      });

      it('returns no token of any kind', async () => {
        await register();
        const response = await reset(await requestToken()).expect(204);
        expect(response.text).not.toMatch(/accessToken|refreshToken|session/);
        expect(response.headers['set-cookie']).toBeUndefined();
      });

      it('revokes every session: the old access and refresh tokens stop working', async () => {
        const { accessToken, refreshToken } = await register();
        await server()
          .post('/auth/logout-all')
          .set('Authorization', 'Bearer not-a-token')
          .expect(401);

        await reset(await requestToken()).expect(204);

        expect(sessions).toEqual([]);
        await server()
          .post('/auth/logout')
          .set('Authorization', `Bearer ${accessToken}`)
          .expect(401);
        await server().post('/auth/refresh').send({ refreshToken }).expect(401);
      });

      it('answers unknown, reused and expired tokens with the same 400, writing nothing', async () => {
        await register();
        const token = await requestToken();
        await reset(token).expect(204);
        const afterReset = users[0].password_hash;

        const unknown = await reset('z'.repeat(43)).expect(400);
        const reused = await reset(token, 'another-horse-battery').expect(400);

        const expiring = await requestToken();
        resetTokens.find(
          (row) => row.token_hash === hashOf(expiring),
        )!.expires_at = new Date(Date.now() - 1000);
        const expired = await reset(expiring, 'another-horse-battery').expect(
          400,
        );

        expect(users[0].password_hash).toBe(afterReset);
        expect(unknown.text).toBe(reused.text);
        expect(expired.text).toBe(reused.text);
        expect((reused.body as { message: string }).message).toBe(
          INVALID_RESET_TOKEN_MESSAGE,
        );
      });

      // Login signs a restricted account in (to appeal), saying so.
      it('lets a restricted account reset, and signs it in restricted', async () => {
        await register();
        restrictedUserIds.add(users[0].id);
        await reset(await requestToken()).expect(204);
        await expect(argon2Verify(users[0].password_hash, NEXT)).resolves.toBe(
          true,
        );
        await login(NEXT)
          .expect(200)
          .expect(({ body }) => {
            expect((body as { restriction: unknown }).restriction).toEqual({
              id: `restriction-${users[0].id}`,
              type: 'suspension',
            });
          });
      });

      it('refuses a link issued before the account was deleted', async () => {
        const { accessToken } = await register();
        const token = await requestToken();
        await server()
          .delete('/users/me')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ password: OLD })
          .expect(204);
        const placeholder = users[0].password_hash;

        await reset(token).expect(400);
        expect(users[0].password_hash).toBe(placeholder);
      });

      it.each([
        [{ token: 'a'.repeat(43) }],
        [{ new_password: NEXT }],
        [{ token: 'a'.repeat(43), new_password: 'p'.repeat(11) }],
        [{ token: 'a'.repeat(43), new_password: 'p'.repeat(129) }],
        [{ token: '', new_password: NEXT }],
        [{ token: 'a'.repeat(129), new_password: NEXT }],
        [{ token: 'a'.repeat(43), new_password: NEXT, user_id: 'x' }],
      ])('rejects %j with 400', async (body) => {
        await server().post('/auth/password/reset').send(body).expect(400);
      });

      it('answers 429 with Retry-After past the per-token bucket', async () => {
        const token = 'q'.repeat(43);
        for (let index = 0; index < 5; index += 1) {
          await reset(token).expect(400);
        }
        const limited = await reset(token).expect(429);
        expect(limited.headers['retry-after']).toMatch(/^\d+$/);
      });

      it('answers 429 with Retry-After past the per-IP bucket', async () => {
        for (let index = 0; index < RESET_IP_MAX; index += 1) {
          await reset(`${index}`.padEnd(43, 'r')).expect(400);
        }
        const limited = await reset('s'.repeat(43)).expect(429);
        expect(limited.headers['retry-after']).toMatch(/^\d+$/);
      });
    });
  });

  describe('app authorization code invalidation', () => {
    const PASSWORD = 'correct-horse-battery';
    const NEXT_PASSWORD = 'brand-new-horse-battery';
    const VERIFIER = 'v'.repeat(64);
    const CHALLENGE = s256(VERIFIER);
    const REDIRECT = 'vscode://avenx-js.avenx/auth';
    const server = () => request(app.getHttpServer());

    const registerAndMint = async () => {
      const reg = await server()
        .post('/auth/register')
        .send({
          username: 'pkce_user',
          email: 'pkce@example.com',
          password: PASSWORD,
        })
        .expect(201);
      const { accessToken } = reg.body as { accessToken: string };
      const auth = await server()
        .post('/auth/app-authorizations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          client_id: 'avenx-vscode',
          redirect_uri: REDIRECT,
          code_challenge: CHALLENGE,
          code_challenge_method: 'S256',
        })
        .expect(201);
      const { code } = auth.body as { code: string };
      return { accessToken, code };
    };

    const exchange = (code: string) =>
      server().post('/auth/app-token').send({
        client_id: 'avenx-vscode',
        redirect_uri: REDIRECT,
        code,
        code_verifier: VERIFIER,
      });

    it('rejects a previously issued app code after logout-all', async () => {
      const { accessToken, code } = await registerAndMint();
      await server()
        .post('/auth/logout-all')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(204);

      await exchange(code).expect(400);
      expect(appCodes).toHaveLength(0);
    });

    it('rejects a previously issued app code after password change', async () => {
      const { accessToken, code } = await registerAndMint();
      await server()
        .post('/auth/password/change')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ current_password: PASSWORD, new_password: NEXT_PASSWORD })
        .expect(204);

      await exchange(code).expect(400);
      expect(appCodes).toHaveLength(0);
    });

    it('rejects a previously issued app code after password reset', async () => {
      const { code } = await registerAndMint();
      await server()
        .post('/auth/password/forgot')
        .send({ email: 'pkce@example.com' })
        .expect(200);
      for (let turn = 0; turn < 10; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      const resetToken = /[A-Za-z0-9_-]{43}/.exec(sentEmails.at(-1)!.text)![0];

      await server()
        .post('/auth/password/reset')
        .send({ token: resetToken, new_password: NEXT_PASSWORD })
        .expect(204);

      await exchange(code).expect(400);
      expect(appCodes).toHaveLength(0);
    });
  });
});
