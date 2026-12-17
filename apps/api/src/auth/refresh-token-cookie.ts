import { ForbiddenException, Injectable } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import type { AuthResponse } from './auth.service';

export const REFRESH_TOKEN_COOKIE = 'refresh_token';

// The path the browser sees: nginx and the web client's development server
// both serve the API under /api and strip the prefix.
const DEFAULT_COOKIE_PATH = '/api/auth';

export type CookieAuthResponse = Omit<AuthResponse, 'refreshToken'>;

export function refreshCookieOptions(env: NodeJS.ProcessEnv): CookieOptions {
  const path = env.AUTH_COOKIE_PATH || DEFAULT_COOKIE_PATH;
  // Ending in /auth keeps the cookie off every route but the auth ones.
  if (!/^(\/[A-Za-z0-9._~-]+)*\/auth$/.test(path)) {
    throw new Error(
      'AUTH_COOKIE_PATH must be the public path of the auth routes, ending in /auth',
    );
  }

  const secure = env.AUTH_COOKIE_SECURE || 'true';
  if (secure !== 'true' && secure !== 'false') {
    throw new Error('AUTH_COOKIE_SECURE must be true or false');
  }
  if (secure === 'false' && env.NODE_ENV === 'production') {
    throw new Error('AUTH_COOKIE_SECURE must not be false in production');
  }

  return {
    httpOnly: true,
    secure: secure === 'true',
    sameSite: 'strict',
    path,
  };
}

// SameSite=Strict still lets a sibling subdomain, or another port of the same
// host, send the cookie. Browsers state the relation in Sec-Fetch-Site, which
// a page cannot set. Older browsers, and all of them on plain HTTP outside
// localhost, omit it: there the host of Origin must be the requested one.
// A request with neither header is refused.
export function isSameOriginRequest(request: Pick<Request, 'headers'>) {
  const site = request.headers['sec-fetch-site'];
  if (site !== undefined) {
    return site === 'same-origin';
  }
  const { origin, host } = request.headers;
  if (!origin || !host) {
    return false;
  }
  try {
    return new URL(origin).host === host.toLowerCase();
  } catch {
    return false;
  }
}

// The refresh token of a browser client: see "Browser clients" in the README.
@Injectable()
export class RefreshTokenCookie {
  private readonly options = refreshCookieOptions(process.env);

  assertSameOrigin(request: Request): void {
    if (!isSameOriginRequest(request)) {
      throw new ForbiddenException(
        'Cookie delivery is only available to same-origin browser requests',
      );
    }
  }

  // Moves the refresh token out of the body and into the cookie, which
  // expires with the session.
  deliver(response: Response, session: AuthResponse): CookieAuthResponse {
    const { refreshToken, ...body } = session;
    response.cookie(REFRESH_TOKEN_COOKIE, refreshToken, {
      ...this.options,
      expires: new Date(session.refreshTokenExpiresAt),
    });
    return body;
  }

  read(request: Request): string | null {
    for (const pair of (request.headers?.cookie ?? '').split(';')) {
      const separator = pair.indexOf('=');
      if (pair.slice(0, separator).trim() === REFRESH_TOKEN_COOKIE) {
        return pair.slice(separator + 1).trim() || null;
      }
    }
    return null;
  }

  clear(response: Response): void {
    response.clearCookie(REFRESH_TOKEN_COOKIE, this.options);
  }

  // For the auth routes, which receive the cookie if the browser has one:
  // clients of the JSON flow never see a Set-Cookie header.
  clearIfSent(request: Request, response: Response): void {
    if (this.read(request) !== null) {
      this.clear(response);
    }
  }
}
