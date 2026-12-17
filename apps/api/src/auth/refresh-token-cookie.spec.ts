import { describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';
import {
  isSameOriginRequest,
  refreshCookieOptions,
  RefreshTokenCookie,
} from './refresh-token-cookie';

const withHeaders = (headers: Record<string, string>) =>
  ({ headers }) as unknown as Request;

describe('refreshCookieOptions', () => {
  it('defaults to a secure, strict cookie on the public auth path', () => {
    for (const env of [
      {},
      { NODE_ENV: 'production' },
      { AUTH_COOKIE_PATH: '', AUTH_COOKIE_SECURE: '' },
    ]) {
      expect(refreshCookieOptions(env)).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        path: '/api/auth',
      });
    }
  });

  it.each(['/auth', '/api/auth', '/community/api/v1.0/auth'])(
    'accepts the path %s',
    (path) => {
      expect(refreshCookieOptions({ AUTH_COOKIE_PATH: path }).path).toBe(path);
    },
  );

  it.each([
    '/',
    '/api',
    'auth',
    '/api/auth/',
    '/api/oauth',
    '//auth',
    '/a;b/auth',
  ])('rejects the path %s', (path) => {
    expect(() => refreshCookieOptions({ AUTH_COOKIE_PATH: path })).toThrow(
      'AUTH_COOKIE_PATH',
    );
  });

  it('allows an insecure cookie outside production only', () => {
    expect(refreshCookieOptions({ AUTH_COOKIE_SECURE: 'false' }).secure).toBe(
      false,
    );
    expect(() =>
      refreshCookieOptions({
        AUTH_COOKIE_SECURE: 'false',
        NODE_ENV: 'production',
      }),
    ).toThrow('must not be false in production');
    expect(() => refreshCookieOptions({ AUTH_COOKIE_SECURE: 'no' })).toThrow(
      'must be true or false',
    );
  });
});

describe('isSameOriginRequest', () => {
  const host = 'example.com:8080';

  it.each<[string, Record<string, string>, boolean]>([
    ['same-origin fetch', { 'sec-fetch-site': 'same-origin' }, true],
    ['cross-site fetch', { 'sec-fetch-site': 'cross-site' }, false],
    ['sibling subdomain or port', { 'sec-fetch-site': 'same-site' }, false],
    ['no initiator', { 'sec-fetch-site': 'none' }, false],
    // Sec-Fetch-Site decides, even if a proxy made Host match.
    [
      'cross-site fetch with a matching Origin',
      { 'sec-fetch-site': 'cross-site', origin: 'http://example.com:8080' },
      false,
    ],
    ['matching Origin', { origin: 'http://example.com:8080' }, true],
    ['other host', { origin: 'http://evil.example' }, false],
    ['sibling subdomain', { origin: 'http://a.example.com:8080' }, false],
    ['other port', { origin: 'http://example.com' }, false],
    ['opaque origin', { origin: 'null' }, false],
    ['neither header', {}, false],
  ])('%s -> %s', (_name, headers, expected) => {
    expect(isSameOriginRequest(withHeaders({ host, ...headers }))).toBe(
      expected,
    );
  });
});

describe('RefreshTokenCookie', () => {
  const cookie = new RefreshTokenCookie();

  it('reads only its own cookie', () => {
    const read = (value: string) => cookie.read(withHeaders({ cookie: value }));
    expect(read('a=1; refresh_token=token-1; b=2')).toBe('token-1');
    expect(read('xrefresh_token=token-1; refresh_token')).toBeNull();
    expect(read('refresh_token=')).toBeNull();
    expect(cookie.read(withHeaders({}))).toBeNull();
  });

  it('clears the cookie only if the request carried it', () => {
    const clearCookie = jest.fn();
    const response = { clearCookie } as unknown as Response;
    cookie.clearIfSent(withHeaders({ cookie: 'other=1' }), response);
    expect(clearCookie).not.toHaveBeenCalled();
    cookie.clearIfSent(withHeaders({ cookie: 'refresh_token=t' }), response);
    expect(clearCookie).toHaveBeenCalledWith(
      'refresh_token',
      expect.objectContaining({ path: '/api/auth', sameSite: 'strict' }),
    );
  });
});
