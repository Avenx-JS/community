import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ALLOW_RESTRICTED } from './allow-restricted.decorator';
import { AuthController } from './auth.controller';
import type { AuthenticatedRequest } from './auth.guard';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuthService } from './auth.service';
import type { AuthResponse } from './auth.service';
import { RefreshTokenCookie } from './refresh-token-cookie';
import { NameAvailabilityService } from '../common/name-availability.service';

describe('AuthController', () => {
  let controller: AuthController;
  let registerResponse: AuthResponse;
  let loginResponse: AuthResponse;
  let registerCalls: unknown[];
  let loginCalls: unknown[];
  let refreshCalls: string[];
  let logoutCalls: string[];
  let logoutAllCalls: string[];
  let changePasswordCalls: string[][];
  let rateLimitCalls: Array<{ scope: string; values: string[] }>;
  let retryAfter: number | null;

  const authService = {
    register: (input: Parameters<AuthService['register']>[0]) => {
      registerCalls.push(input);
      return Promise.resolve(registerResponse);
    },
    login: (input: Parameters<AuthService['login']>[0]) => {
      loginCalls.push(input);
      return Promise.resolve(loginResponse);
    },
    refresh: (token: string) => {
      refreshCalls.push(token);
      return Promise.resolve(loginResponse);
    },
    logout: (token: string) => {
      logoutCalls.push(token);
      return Promise.resolve();
    },
    logoutAll: (userId: string) => {
      logoutAllCalls.push(userId);
      return Promise.resolve();
    },
    changePassword: (userId: string, current: string, next: string) => {
      changePasswordCalls.push([userId, current, next]);
      return Promise.resolve();
    },
  } satisfies Pick<
    AuthService,
    'register' | 'login' | 'refresh' | 'logout' | 'logoutAll' | 'changePassword'
  >;
  const rateLimitService = {
    enforceRegistration: (ip: string, username: string, email: string) => {
      rateLimitCalls.push({ scope: 'register', values: [ip, username, email] });
      return Promise.resolve(retryAfter);
    },
    enforceLogin: (ip: string, identifier: string) => {
      rateLimitCalls.push({ scope: 'login', values: [ip, identifier] });
      return Promise.resolve(retryAfter);
    },
    enforceRefresh: (ip: string, token: string) => {
      rateLimitCalls.push({ scope: 'refresh', values: [ip, token] });
      return Promise.resolve(retryAfter);
    },
    enforcePasswordChange: (ip: string, userId: string) => {
      rateLimitCalls.push({ scope: 'password-change', values: [ip, userId] });
      return Promise.resolve(retryAfter);
    },
  } satisfies Pick<
    AuthRateLimitService,
    | 'enforceRegistration'
    | 'enforceLogin'
    | 'enforceRefresh'
    | 'enforcePasswordChange'
  >;

  beforeEach(async () => {
    registerResponse = {
      accessToken: 'registration-token',
      tokenType: 'Bearer',
      expiresAt: new Date().toISOString(),
      refreshToken: 'registration-refresh-token',
      refreshTokenExpiresAt: new Date().toISOString(),
      user: {
        id: 'user-id',
        username: 'sample',
      },
    };
    loginResponse = { ...registerResponse, accessToken: 'login-token' };
    registerCalls = [];
    loginCalls = [];
    refreshCalls = [];
    logoutCalls = [];
    logoutAllCalls = [];
    changePasswordCalls = [];
    rateLimitCalls = [];
    retryAfter = null;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: AuthRateLimitService, useValue: rateLimitService },
        { provide: NameAvailabilityService, useValue: {} },
        RefreshTokenCookie,
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('delegates registration and login to the auth service', async () => {
    const registration = {
      username: 'sample',
      email: 'sample@example.com',
      password: 'password',
    };
    const login = { identifier: 'sample@example.com', password: 'password' };
    const request = { ip: '192.0.2.1', socket: { remoteAddress: 'local' } };
    const response = { setHeader: jest.fn() };
    await expect(
      controller.register(registration, request as never, response as never),
    ).resolves.toEqual(registerResponse);
    await expect(
      controller.login(login, request as never, response as never),
    ).resolves.toEqual(loginResponse);
    // The JSON flow never touches cookies: the mock has no cookie().
    expect(registerCalls).toEqual([registration]);
    expect(loginCalls).toEqual([login]);
    expect(rateLimitCalls).toEqual([
      {
        scope: 'register',
        values: ['192.0.2.1', 'sample', 'sample@example.com'],
      },
      { scope: 'login', values: ['192.0.2.1', 'sample@example.com'] },
    ]);
  });

  it('delivers the refresh token as a cookie on request, not to the service', async () => {
    const response = { setHeader: jest.fn(), cookie: jest.fn() };
    const login = { identifier: 'sample@example.com', password: 'password' };
    const body = await controller.login(
      { ...login, refreshTokenDelivery: 'cookie' },
      {
        ip: '192.0.2.1',
        headers: { 'sec-fetch-site': 'same-origin' },
      } as never,
      response as never,
    );
    expect(body).not.toHaveProperty('refreshToken');
    expect(body).toMatchObject({ accessToken: 'login-token' });
    expect(loginCalls).toEqual([login]);
    expect(response.cookie).toHaveBeenCalledWith(
      'refresh_token',
      'registration-refresh-token',
      expect.objectContaining({
        httpOnly: true,
        expires: new Date(loginResponse.refreshTokenExpiresAt),
      }),
    );
  });

  it('refuses cookie delivery to another site before counting the attempt', async () => {
    await expect(
      controller.refresh(
        { refreshTokenDelivery: 'cookie' },
        {
          ip: '192.0.2.1',
          headers: {
            'sec-fetch-site': 'cross-site',
            cookie: 'refresh_token=token',
          },
        } as never,
        {} as never,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(rateLimitCalls).toEqual([]);
    expect(refreshCalls).toEqual([]);
  });

  it('logs out the bearer token authenticated by the guard', async () => {
    const request = {
      accessToken: 'current-session-token',
      user: { id: 'user-id' },
    } as AuthenticatedRequest;
    const response = { clearCookie: jest.fn() };

    await controller.logout(request, response as never);
    expect(response.clearCookie).not.toHaveBeenCalled();

    expect(logoutCalls).toEqual(['current-session-token']);
  });

  it('rotates refresh tokens and revokes all user sessions on request', async () => {
    const request = { ip: '192.0.2.1', socket: { remoteAddress: 'local' } };
    const response = { setHeader: jest.fn() };
    await expect(
      controller.refresh(
        { refreshToken: 'current-refresh-token' },
        request as never,
        response as never,
      ),
    ).resolves.toEqual(loginResponse);

    const authenticatedRequest = {
      accessToken: 'current-session-token',
      user: { id: 'user-id' },
    } as AuthenticatedRequest;
    await controller.logoutAll(authenticatedRequest, response as never);

    expect(refreshCalls).toEqual(['current-refresh-token']);
    expect(logoutAllCalls).toEqual(['user-id']);
  });

  it('changes the password of the token user after its own rate limit', async () => {
    const request = {
      ip: '192.0.2.1',
      socket: { remoteAddress: 'local' },
      accessToken: 'current-session-token',
      user: { id: 'user-id' },
    } as unknown as AuthenticatedRequest;
    const response = { setHeader: jest.fn() };

    await expect(
      controller.changePassword(
        {
          current_password: 'current-horse-battery',
          new_password: 'next-horse-battery-staple',
        },
        request,
        response as never,
      ),
    ).resolves.toBeUndefined();

    expect(rateLimitCalls).toEqual([
      { scope: 'password-change', values: ['192.0.2.1', 'user-id'] },
    ]);
    expect(changePasswordCalls).toEqual([
      ['user-id', 'current-horse-battery', 'next-horse-battery-staple'],
    ]);
  });

  it('sets Retry-After and does not change the password when limited', async () => {
    retryAfter = 1200;
    const response = { setHeader: jest.fn() };

    await expect(
      controller.changePassword(
        {
          current_password: 'current-horse-battery',
          new_password: 'next-horse-battery-staple',
        },
        {
          ip: '192.0.2.1',
          socket: { remoteAddress: 'local' },
          user: { id: 'user-id' },
        } as unknown as AuthenticatedRequest,
        response as never,
      ),
    ).rejects.toMatchObject({ status: 429 });
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '1200');
    expect(changePasswordCalls).toEqual([]);
  });

  it('allows restricted accounts to change their password', () => {
    expect(
      Reflect.getMetadata(
        ALLOW_RESTRICTED,
        Object.getOwnPropertyDescriptor(
          AuthController.prototype,
          'changePassword',
        )?.value as object,
      ),
    ).toBe(true);
  });

  it('sets Retry-After and rejects requests denied by the limiter', async () => {
    retryAfter = 60;
    const response = { setHeader: jest.fn() };
    await expect(
      controller.login(
        { identifier: 'sample@example.com', password: 'password' },
        { ip: '192.0.2.1', socket: { remoteAddress: 'local' } } as never,
        response as never,
      ),
    ).rejects.toMatchObject({ status: 429 });
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '60');
    expect(loginCalls).toHaveLength(0);
  });
});
