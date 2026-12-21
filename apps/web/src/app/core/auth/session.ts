import { isPlatformBrowser } from '@angular/common';
import { HttpContext, HttpContextToken } from '@angular/common/http';
import {
  computed,
  inject,
  Injectable,
  makeStateKey,
  PLATFORM_ID,
  signal,
  TransferState,
} from '@angular/core';
import { Api } from '../api/generated/api';
import { authLogin } from '../api/generated/fn/auth/auth-login';
import { authLogout } from '../api/generated/fn/auth/auth-logout';
import { authRefresh } from '../api/generated/fn/auth/auth-refresh';
import { authRegister } from '../api/generated/fn/auth/auth-register';
import {
  AuthTokensResponse,
  AuthUserResponse,
  CookieAuthTokensResponse,
} from '../api/generated/models';
import { StrictHttpResponse } from '../api/generated/strict-http-response';
import { AccountNotices } from '../errors/account-notices';
import { AccountRestriction, failureOf } from '../errors/api-error';
import { Tabs } from './tabs';

export interface ActiveSession {
  accessToken: string;
  /** When it was received and when to replace it, by the clock of this device. */
  receivedAt: number;
  staleAt: number;
  user: AuthUserResponse;
  restriction: AccountRestriction | null;
}

/**
 * Set on the requests Session makes itself: the access token to send, or null
 * for none. The session interceptor must not refresh on their 401.
 */
export const SESSION_REQUEST = new HttpContextToken<string | null | undefined>(() => undefined);

/** Set by the server in every page it renders. */
const RENDERED_FOR_GUEST = makeStateKey<boolean>('rendered-for-guest');

const COOKIE = { refreshTokenDelivery: 'cookie' } as const;
const REPLY_TIME_MS = 50;
const EXPIRY_MARGIN_MS = 30_000;

/**
 * Who is signed in. The access token is only in memory, the refresh token in a
 * cookie that scripts cannot read.
 *
 * All tabs share one session at the API, and a refresh replaces both tokens for
 * all of them. So everything that changes the cookie runs under a lock, and the
 * tabs tell each other the new access token.
 */
@Injectable({ providedIn: 'root' })
export class Session {
  private readonly api = inject(Api);
  private readonly notices = inject(AccountNotices);
  private readonly tabs = inject(Tabs);
  private readonly inBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly transferState = inject(TransferState);

  private readonly active = signal<ActiveSession | null>(null);
  private readonly settledState = signal(false);
  private readonly restoreErrorState = signal<unknown>(null);
  private restoring: Promise<void> | null = null;
  private renewing: Promise<void> | null = null;
  private onAnswer: (() => void) | null = null;

  /** The signed-in user, or null. Drop user-specific state when it changes. */
  readonly user = computed(() => this.active()?.user ?? null, {
    equal: (a, b) => a?.id === b?.id && a?.username === b?.username,
  });
  /** False until it is known whether someone is signed in. */
  readonly settled = this.settledState.asReadonly();
  private readonly renderedForGuest =
    !this.inBrowser || this.transferState.get(RENDERED_FOR_GUEST, false);
  /**
   * The page came from the server, which renders it for a guest, and it is not
   * known yet whether someone is signed in. Public content keeps showing the
   * guest's view until then; `asGuest()` requests belong to it.
   */
  readonly presumedGuest = computed(() => this.renderedForGuest && !this.settled());
  /** Why that could not be found out, such as a network failure. */
  readonly restoreError = this.restoreErrorState.asReadonly();

  constructor() {
    if (!this.inBrowser) {
      this.transferState.set(RENDERED_FOR_GUEST, true);
    }
    this.tabs.listen((message) => {
      switch (message.type) {
        case 'request': {
          const session = this.active();
          if (session) {
            this.tabs.post({ type: 'signed-in', session });
          }
          break;
        }
        case 'signed-in':
          if (this.adopt(message.session)) {
            this.onAnswer?.();
          }
          break;
        case 'signed-out':
          this.drop();
          break;
      }
    });
  }

  /**
   * Resolves when it is known whether someone is signed in; never rejects. The
   * first call after a page load restores the session, as does one after a
   * failed attempt.
   */
  restored(): Promise<void> {
    return (this.restoring ??= this.restore());
  }

  async signIn(identifier: string, password: string): Promise<void> {
    await this.tabs.exclusive(async () => {
      const body = { identifier, password, ...COOKIE };
      this.start(await this.api.invoke$Response(authLogin, { body }, asSessionRequest(null)));
    });
  }

  async register(username: string, email: string, password: string): Promise<void> {
    await this.tabs.exclusive(async () => {
      const body = { username, email, password, ...COOKIE };
      this.start(await this.api.invoke$Response(authRegister, { body }, asSessionRequest(null)));
    });
  }

  /**
   * Ends the session in every tab. Rejects, and stays signed in, if the API
   * cannot be reached: the cookie would otherwise sign the user in again.
   */
  async signOut(): Promise<void> {
    await this.tabs.exclusive(async () => {
      const session = this.active();
      if (!session) {
        return;
      }
      try {
        await this.revoke(session);
      } catch (error) {
        if (failureOf(error).kind !== 'unauthenticated') {
          throw error;
        }
        // Logging out needs a valid access token. Without a new one, the
        // session has already ended.
        await this.refresh();
        const renewed = this.active();
        if (renewed) {
          await this.revoke(renewed);
        }
      }
      this.end();
    });
  }

  /** For when the API has ended the session, such as after a password reset. */
  end(): void {
    this.drop();
    this.tabs.post({ type: 'signed-out' });
  }

  /** What to send a request with. Renewed first if it is about to expire. */
  async credential(): Promise<ActiveSession | null> {
    await this.restored();
    const session = this.active();
    // Waiting for a 401 is not enough: public routes answer an expired token
    // as if nobody were signed in.
    if (!session || Date.now() < session.staleAt) {
      return session;
    }
    try {
      return await this.renew(session);
    } catch {
      // The API decides. Public routes still work.
      return session;
    }
  }

  /**
   * Replaces a rejected or expired access token. Null if the session has ended
   * or now belongs to another user, for whom the request was not meant.
   * Rejects if the API cannot answer; the session then stays.
   */
  async renew(rejected: ActiveSession): Promise<ActiveSession | null> {
    if (this.isCurrent(rejected)) {
      this.renewing ??= this.tabs
        .exclusive(async () => {
          // Another tab may have done it while this one waited for the lock,
          // and its message may still be on the way. A second refresh would
          // invalidate the token it has just received.
          if (this.isCurrent(rejected)) {
            await this.askOtherTabs();
          }
          if (this.isCurrent(rejected)) {
            await this.refresh();
          }
        })
        .finally(() => (this.renewing = null));
      await this.renewing;
    }
    const session = this.active();
    return session?.user.id === rejected.user.id ? session : null;
  }

  private async restore(): Promise<void> {
    if (!this.inBrowser) {
      return;
    }
    try {
      await this.tabs.exclusive(async () => {
        if (!this.active()) {
          await this.askOtherTabs();
        }
        if (!this.active()) {
          await this.refresh();
        }
      });
      this.restoreErrorState.set(null);
    } catch (error) {
      this.restoring = null;
      this.restoreErrorState.set(error);
    }
    this.settledState.set(true);
  }

  // Resolves once this tab has a newer session, or nobody has answered with one.
  // Also saves refreshes, which the API limits per IP address.
  private async askOtherTabs(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.onAnswer = resolve;
      setTimeout(resolve, REPLY_TIME_MS);
      this.tabs.post({ type: 'request' });
    });
    this.onAnswer = null;
  }

  // Only under the lock: the API takes two requests with the same refresh token
  // for theft and revokes the session.
  private async refresh(): Promise<void> {
    try {
      this.start(
        await this.api.invoke$Response(authRefresh, { body: COOKIE }, asSessionRequest(null)),
      );
    } catch (error) {
      if (failureOf(error).kind !== 'unauthenticated') {
        throw error;
      }
      if (this.active()) {
        this.end();
      }
    }
  }

  private revoke(session: ActiveSession): Promise<void> {
    return this.api.invoke(authLogout, undefined, asSessionRequest(session.accessToken));
  }

  private start(response: StrictHttpResponse<AuthTokensResponse | CookieAuthTokensResponse>): void {
    const session = toSession(response);
    this.adopt(session);
    this.tabs.post({ type: 'signed-in', session });
  }

  /** False if the known session is at least as recent. */
  private adopt(session: ActiveSession): boolean {
    const known = this.active();
    if (known && (this.isCurrent(session) || known.receivedAt > session.receivedAt)) {
      return false;
    }
    if (known?.user.id !== session.user.id) {
      this.notices.clear();
    }
    this.notices.setRestriction(session.restriction);
    this.active.set(session);
    this.restoreErrorState.set(null);
    return true;
  }

  private drop(): void {
    this.active.set(null);
    this.notices.clear();
  }

  private isCurrent(session: ActiveSession): boolean {
    return this.active()?.accessToken === session.accessToken;
  }
}

/** For a request that must not wait for the session: it is sent without a token. */
export function asGuest(): HttpContext {
  return asSessionRequest(null);
}

function asSessionRequest(accessToken: string | null): HttpContext {
  return new HttpContext().set(SESSION_REQUEST, accessToken);
}

function toSession({
  body,
  headers,
}: StrictHttpResponse<AuthTokensResponse | CookieAuthTokensResponse>): ActiveSession {
  const receivedAt = Date.now();
  // The lifetime by the server's clock: this device's may be wrong.
  const sentAt = Date.parse(headers.get('Date') ?? '') || receivedAt;
  const { restriction } = body;
  return {
    accessToken: body.accessToken,
    receivedAt,
    staleAt: receivedAt + Date.parse(body.expiresAt) - sentAt - EXPIRY_MARGIN_MS,
    user: body.user,
    restriction: restriction
      ? {
          type: restriction.type,
          expiresAt: restriction.expires_at ?? null,
          id: restriction.id,
        }
      : null,
  };
}
