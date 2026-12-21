import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import type { Pool } from 'mysql2/promise';
import {
  AppAuthorizationService,
  INSERT_APP_CODE_SQL,
  INVALID_APP_CODE_MESSAGE,
  LOCK_APP_CODE_SQL,
  USE_APP_CODE_SQL,
  s256,
} from './app-authorization.service';
import { hashOpaqueToken, type AuthService } from './auth.service';

const VERIFIER = 'v'.repeat(64);
const CHALLENGE = s256(VERIFIER);
const REDIRECT = 'vscode://avenx-js.avenx/auth';
const ORIGIN = { ipPrefix: null, userAgent: 'VS Code' };

function pool(answer: (sql: string) => unknown) {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const execute = (sql: string, values: unknown[] = []) => {
    statements.push({ sql, values });
    return Promise.resolve([answer(sql), []]);
  };
  const calls = { commit: 0, rollback: 0 };
  const connection = {
    execute,
    beginTransaction: () => Promise.resolve(),
    commit: () => {
      calls.commit += 1;
      return Promise.resolve();
    },
    rollback: () => {
      calls.rollback += 1;
      return Promise.resolve();
    },
    release: () => undefined,
  };
  return {
    statements,
    calls,
    pool: {
      execute,
      getConnection: () => Promise.resolve(connection),
    } as unknown as Pool,
  };
}

function authService(session: unknown = { accessToken: 'a' }) {
  const createSessionForUser = jest.fn<
    (userId: string, origin: unknown) => Promise<unknown>
  >(() => Promise.resolve(session));
  return {
    createSessionForUser,
    service: { createSessionForUser } as unknown as AuthService,
  };
}

function codeRow(overrides: Record<string, unknown> = {}) {
  return {
    user_id: 'u-1',
    client_id: 'avenx-vscode',
    redirect_uri: REDIRECT,
    code_challenge: CHALLENGE,
    used_at: null,
    expired: 0,
    ...overrides,
  };
}

describe('AppAuthorizationService.authorize', () => {
  it('stores only the hash of a fresh code, bound to client, redirect and challenge', async () => {
    const { pool: p, statements } = pool(() => ({ affectedRows: 1 }));
    const result = await new AppAuthorizationService(
      p,
      authService().service,
    ).authorize('u-1', {
      clientId: 'avenx-vscode',
      redirectUri: REDIRECT,
      codeChallenge: CHALLENGE,
    });

    expect(result.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.redirect_uri).toBe(REDIRECT);
    expect(statements).toEqual([
      {
        sql: INSERT_APP_CODE_SQL,
        values: [
          hashOpaqueToken(result.code),
          'u-1',
          'avenx-vscode',
          REDIRECT,
          CHALLENGE,
          300,
        ],
      },
    ]);
  });

  it('accepts the URI scheme of editors built on VS Code', async () => {
    const { pool: p } = pool(() => ({ affectedRows: 1 }));
    await expect(
      new AppAuthorizationService(p, authService().service).authorize('u-1', {
        clientId: 'avenx-vscode',
        redirectUri: 'cursor://avenx-js.avenx/auth',
        codeChallenge: CHALLENGE,
      }),
    ).resolves.toMatchObject({ redirect_uri: 'cursor://avenx-js.avenx/auth' });
  });

  it.each([
    ['an unknown client', 'other-app', REDIRECT],
    ['a web redirect', 'avenx-vscode', 'https://evil.example/auth'],
    ['another extension', 'avenx-vscode', 'vscode://evil.ext/auth'],
    ['a longer path', 'avenx-vscode', `${REDIRECT}/../x`],
  ])('refuses %s and stores nothing', async (_, clientId, redirectUri) => {
    const { pool: p, statements } = pool(() => ({ affectedRows: 1 }));
    await expect(
      new AppAuthorizationService(p, authService().service).authorize('u-1', {
        clientId,
        redirectUri,
        codeChallenge: CHALLENGE,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(statements).toEqual([]);
  });
});

describe('AppAuthorizationService.exchange', () => {
  const request = {
    clientId: 'avenx-vscode',
    redirectUri: REDIRECT,
    code: 'c'.repeat(43),
    codeVerifier: VERIFIER,
  };

  it('uses the code up and opens a session for its account', async () => {
    const {
      pool: p,
      statements,
      calls,
    } = pool((sql) =>
      sql === LOCK_APP_CODE_SQL ? [codeRow()] : { affectedRows: 1 },
    );
    const auth = authService({ accessToken: 'token' });
    const session = await new AppAuthorizationService(p, auth.service).exchange(
      request,
      ORIGIN,
    );

    expect(session).toEqual({ accessToken: 'token' });
    expect(statements.map((s) => s.sql)).toEqual([
      LOCK_APP_CODE_SQL,
      USE_APP_CODE_SQL,
    ]);
    expect(statements[0].values).toEqual([hashOpaqueToken(request.code)]);
    expect(calls.commit).toBe(1);
    expect(auth.createSessionForUser).toHaveBeenCalledWith('u-1', ORIGIN);
  });

  it.each([
    ['an unknown code', null, request],
    ['a used code', codeRow({ used_at: new Date() }), request],
    ['an expired code', codeRow({ expired: 1 }), request],
    [
      'a wrong verifier',
      codeRow(),
      { ...request, codeVerifier: 'w'.repeat(64) },
    ],
    ['another client', codeRow(), { ...request, clientId: 'other' }],
    [
      'another redirect',
      codeRow(),
      { ...request, redirectUri: 'vscode-insiders://avenx-js.avenx/auth' },
    ],
  ])('refuses %s with the one generic message', async (_, row, attempt) => {
    const { pool: p } = pool((sql) =>
      sql === LOCK_APP_CODE_SQL ? (row ? [row] : []) : { affectedRows: 1 },
    );
    const auth = authService();
    await expect(
      new AppAuthorizationService(p, auth.service).exchange(attempt, ORIGIN),
    ).rejects.toThrow(INVALID_APP_CODE_MESSAGE);
    expect(auth.createSessionForUser).not.toHaveBeenCalled();
  });

  it('burns the code on a wrong verifier, so it cannot be guessed twice', async () => {
    const { pool: p, statements } = pool((sql) =>
      sql === LOCK_APP_CODE_SQL ? [codeRow()] : { affectedRows: 1 },
    );
    await expect(
      new AppAuthorizationService(p, authService().service).exchange(
        { ...request, codeVerifier: 'w'.repeat(64) },
        ORIGIN,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(statements.map((s) => s.sql)).toContain(USE_APP_CODE_SQL);
  });

  it('refuses a code whose account was deleted in between', async () => {
    const { pool: p } = pool((sql) =>
      sql === LOCK_APP_CODE_SQL ? [codeRow()] : { affectedRows: 1 },
    );
    await expect(
      new AppAuthorizationService(p, authService(null).service).exchange(
        request,
        ORIGIN,
      ),
    ).rejects.toThrow(INVALID_APP_CODE_MESSAGE);
  });
});
