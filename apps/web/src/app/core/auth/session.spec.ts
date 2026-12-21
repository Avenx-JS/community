import {
  HttpBackend,
  HttpClient,
  HttpErrorResponse,
  HttpEvent,
  HttpHeaders,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  makeStateKey,
  PLATFORM_ID,
  Provider,
  TransferState,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { from, Observable } from 'rxjs';
import { Api } from '../api/generated/api';
import { postsFindAll } from '../api/generated/fn/posts/posts-find-all';
import { savedPostsSave } from '../api/generated/fn/saved-posts/saved-posts-save';
import { provideApi } from '../api/provide-api';
import { AccountNotices } from '../errors/account-notices';
import { failureOf } from '../errors/api-error';
import { asGuest, Session } from './session';
import { sessionInterceptor } from './session.interceptor';
import { TabMessage, Tabs } from './tabs';

/** The auth routes as the API has them: one access token per session, and single-use refresh tokens. */
class FakeApi implements HttpBackend {
  /** The refresh token in the cookie, which all tabs share. */
  cookie: string | null = null;
  accessToken: string | null = null;
  readonly used = new Set<string>();
  readonly requests: string[] = [];
  readonly sentTokens: (string | null)[] = [];
  user = 'sam';
  restriction: object | undefined;
  lifetimeMs = 15 * 60_000;
  /** Status to answer a path with instead. */
  readonly failing = new Map<string, number>();
  private count = 0;

  handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    return from(this.respond(request));
  }

  private async respond(request: HttpRequest<unknown>): Promise<HttpEvent<unknown>> {
    this.requests.push(request.url);
    this.sentTokens.push(request.headers.get('Authorization')?.slice(7) ?? null);
    const cookie = this.cookie;
    await new Promise((resolve) => setTimeout(resolve, 2));
    const status = this.failing.get(request.url);
    const [code, body] = status ? [status, {}] : this.answer(request, cookie);
    if (code >= 400) {
      // Not an Error, but what Angular rejects with.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw new HttpErrorResponse({ status: code, error: body, url: request.url });
    }
    return new HttpResponse({
      status: code,
      body,
      headers: new HttpHeaders({ Date: new Date().toUTCString() }),
    });
  }

  countOf(url: string): number {
    return this.requests.filter((entry) => entry === url).length;
  }

  private answer(request: HttpRequest<unknown>, cookie: string | null): [number, unknown] {
    const signedIn =
      this.accessToken !== null &&
      request.headers.get('Authorization') === `Bearer ${this.accessToken}`;
    switch (request.url) {
      case '/api/auth/login':
        return (request.body as { password: string }).password === 'right'
          ? [200, this.issue()]
          : [401, {}];
      case '/api/auth/refresh':
        if (cookie === null || this.used.has(cookie)) {
          this.revoke();
          return [401, {}];
        }
        this.used.add(cookie);
        return [200, this.issue()];
      case '/api/auth/logout':
        if (signedIn) {
          this.revoke();
        }
        return [signedIn ? 204 : 401, null];
      case '/api/posts':
        return [200, {}];
      default:
        return [signedIn ? 204 : 401, null];
    }
  }

  private revoke(): void {
    this.cookie = null;
    this.accessToken = null;
  }

  private issue() {
    this.count += 1;
    this.cookie = `refresh-${this.count}`;
    this.accessToken = `access-${this.count}`;
    return {
      accessToken: this.accessToken,
      expiresAt: new Date(Date.now() + this.lifetimeMs).toISOString(),
      refreshTokenExpiresAt: '',
      tokenType: 'Bearer',
      user: { id: this.user, username: this.user },
      restriction: this.restriction,
    };
  }
}

/** Tabs of one browser: one lock, and messages that arrive a little later. */
class FakeBrowser {
  private readonly listeners: ((message: TabMessage) => void)[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  tab(): Pick<Tabs, 'post' | 'listen' | 'exclusive'> {
    let own: ((message: TabMessage) => void) | null = null;
    return {
      listen: (listener) => {
        own = listener;
        this.listeners.push(listener);
      },
      post: (message) => {
        const others = this.listeners.filter((listener) => listener !== own);
        setTimeout(() => others.forEach((listener) => listener(structuredClone(message))));
      },
      exclusive: (action) => {
        const result = this.queue.then(action);
        this.queue = result.catch(() => undefined);
        return result;
      },
    };
  }
}

describe('Session', () => {
  let server: FakeApi;
  let browser: FakeBrowser;

  beforeEach(() => {
    server = new FakeApi();
    browser = new FakeBrowser();
  });

  function openTab(providers: Provider[] = []) {
    const injector = createEnvironmentInjector(
      [
        provideApi(sessionInterceptor),
        { provide: HttpBackend, useValue: server },
        { provide: Tabs, useValue: browser.tab() },
        Api,
        AccountNotices,
        Session,
        ...providers,
      ],
      TestBed.inject(EnvironmentInjector),
    );
    return {
      api: injector.get(Api),
      http: injector.get(HttpClient),
      notices: injector.get(AccountNotices),
      session: injector.get(Session),
    };
  }

  async function openSignedInTab() {
    const tab = openTab();
    await tab.session.signIn('sam', 'right');
    return tab;
  }

  const messagesDelivered = () => new Promise((resolve) => setTimeout(resolve, 5));
  const save = (tab: { api: Api }) => tab.api.invoke(savedPostsSave, { id: 'p-1' });

  it('is restored from the cookie after a reload', async () => {
    await openSignedInTab();
    browser = new FakeBrowser();

    const { session } = openTab();
    expect(session.settled()).toBe(false);
    await session.restored();
    expect(session.user()?.username).toBe('sam');
    expect(session.settled()).toBe(true);
  });

  it('knows a guest, without an error', async () => {
    const { session, api } = openTab();
    await api.invoke(postsFindAll);
    expect(session.user()).toBeNull();
    expect(session.settled()).toBe(true);
    expect(session.restoreError()).toBeNull();
    expect(server.sentTokens).toEqual([null, null]);
  });

  it('presumes a guest on a page from the server, until it knows better', async () => {
    await openSignedInTab();
    browser = new FakeBrowser();
    const state = new TransferState();
    state.set(makeStateKey<boolean>('rendered-for-guest'), true);
    const { session, api } = openTab([{ provide: TransferState, useValue: state }]);
    expect(session.presumedGuest()).toBe(true);
    // What a guest sees needs neither the session nor a token.
    server.requests.length = 0;
    await api.invoke(postsFindAll, undefined, asGuest());
    expect(server.requests).toEqual(['/api/posts']);
    expect(server.sentTokens.at(-1)).toBeNull();

    await session.restored();
    expect(session.presumedGuest()).toBe(false);
    expect(session.user()?.username).toBe('sam');
  });

  it('restores nothing on the server, and says so to the browser', async () => {
    const state = new TransferState();
    const { session } = openTab([
      { provide: TransferState, useValue: state },
      { provide: PLATFORM_ID, useValue: 'server' },
    ]);
    await session.restored();
    expect(server.requests).toEqual([]);
    expect(session.presumedGuest()).toBe(true);
    expect(state.toJson()).toContain('rendered-for-guest');
  });

  it('waits for the session before the first request', async () => {
    await openSignedInTab();
    browser = new FakeBrowser();
    await openTab().api.invoke(postsFindAll);
    expect(server.requests.slice(-2)).toEqual(['/api/auth/refresh', '/api/posts']);
    expect(server.sentTokens.at(-1)).toBe(server.accessToken);
  });

  it('tries again after a failed restore', async () => {
    await openSignedInTab();
    browser = new FakeBrowser();
    server.failing.set('/api/auth/refresh', 503);
    const { session } = openTab();
    await session.restored();
    expect(failureOf(session.restoreError()).kind).toBe('server');

    server.failing.clear();
    await session.restored();
    expect(session.user()?.username).toBe('sam');
    expect(session.restoreError()).toBeNull();
  });

  it('refreshes once for several parallel 401s, and repeats each request once', async () => {
    const tab = await openSignedInTab();
    await tab.session.restored();
    server.accessToken = 'replaced';

    await Promise.all([save(tab), save(tab), save(tab)]);
    expect(server.countOf('/api/auth/refresh')).toBe(1);
    expect(server.countOf('/api/posts/p-1/save')).toBe(6);
    expect(tab.session.user()).not.toBeNull();
  });

  it('does not repeat a second time, and stays signed in', async () => {
    const tab = await openSignedInTab();
    server.failing.set('/api/posts/p-1/save', 401);
    await expect(save(tab)).rejects.toMatchObject({ failure: { kind: 'unauthenticated' } });
    expect(server.countOf('/api/posts/p-1/save')).toBe(2);
    expect(tab.session.user()).not.toBeNull();
  });

  it('ends when the refresh is refused', async () => {
    const tab = await openSignedInTab();
    server.accessToken = null;
    server.cookie = null;
    await expect(save(tab)).rejects.toMatchObject({ failure: { kind: 'unauthenticated' } });
    expect(tab.session.user()).toBeNull();
    expect(server.countOf('/api/posts/p-1/save')).toBe(1);
  });

  it('survives a refresh that gets no answer', async () => {
    const tab = await openSignedInTab();
    server.accessToken = 'replaced';
    server.failing.set('/api/auth/refresh', 503);
    await expect(save(tab)).rejects.toMatchObject({ failure: { kind: 'server' } });
    expect(tab.session.user()).not.toBeNull();
  });

  // Public routes treat an expired token as no token, so there is no 401.
  it('renews an expiring token before it is sent', async () => {
    server.lifetimeMs = 1000;
    const tab = await openSignedInTab();
    server.lifetimeMs = 15 * 60_000;
    await tab.api.invoke(postsFindAll);
    expect(server.countOf('/api/auth/refresh')).toBe(1);
    expect(server.sentTokens.at(-1)).toBe(server.accessToken);
  });

  it('does not refresh after a failed login', async () => {
    const { session } = openTab();
    await expect(session.signIn('sam', 'wrong')).rejects.toMatchObject({
      failure: { kind: 'unauthenticated' },
    });
    expect(server.requests).toEqual(['/api/auth/login']);
  });

  it.each(['https://example.com/api/posts', '//example.com/api/', '/apis/posts', '/assets/a.json'])(
    'sends no token to %s',
    async (url) => {
      const { http } = await openSignedInTab();
      await new Promise<void>((resolve) =>
        http.get(url).subscribe({ complete: resolve, error: () => resolve() }),
      );
      expect(server.requests.at(-1)).toBe(url);
      expect(server.sentTokens.at(-1)).toBeNull();
    },
  );

  it('passes a restriction with its ID on, and drops it when it is lifted', async () => {
    server.restriction = { id: 'r-1', type: 'ban' };
    const tab = await openSignedInTab();
    expect(tab.notices.restriction()).toEqual({ id: 'r-1', type: 'ban', expiresAt: null });

    server.restriction = undefined;
    server.accessToken = 'replaced';
    await save(tab);
    expect(tab.notices.restriction()).toBeNull();
  });

  describe('signing out', () => {
    it('ends the session at the API, and clears what belongs to the user', async () => {
      const tab = await openSignedInTab();
      tab.notices.report({ kind: 'email-unverified' });
      await tab.session.signOut();
      expect(tab.session.user()).toBeNull();
      expect(tab.notices.emailUnverified()).toBe(false);
      expect(server.cookie).toBeNull();
    });

    it('works with an expired access token', async () => {
      const tab = await openSignedInTab();
      server.accessToken = 'replaced';
      await tab.session.signOut();
      expect(server.cookie).toBeNull();
      expect(tab.session.user()).toBeNull();
    });

    // The cookie is still there: claiming to be signed out would be wrong.
    it('fails and stays signed in without an answer', async () => {
      const tab = await openSignedInTab();
      server.failing.set('/api/auth/logout', 503);
      await expect(tab.session.signOut()).rejects.toMatchObject({ failure: { kind: 'server' } });
      expect(tab.session.user()).not.toBeNull();
    });
  });

  describe('with two tabs', () => {
    async function openTwoTabs() {
      const first = await openSignedInTab();
      const second = openTab();
      await second.session.restored();
      return { first, second };
    }

    it('takes the session over from another tab without a refresh', async () => {
      const { second } = await openTwoTabs();
      expect(second.session.user()?.username).toBe('sam');
      expect(server.countOf('/api/auth/refresh')).toBe(0);
    });

    it('keeps both signed in when their tokens expire together', async () => {
      const { first, second } = await openTwoTabs();
      server.accessToken = 'replaced';
      await Promise.all([save(first), save(second), save(first), save(second)]);
      await messagesDelivered();
      expect(first.session.user()).not.toBeNull();
      expect(second.session.user()).not.toBeNull();

      // Both have the latest token: nobody needs another refresh.
      expect(server.countOf('/api/auth/refresh')).toBe(1);
      await Promise.all([save(first), save(second)]);
      expect(server.countOf('/api/auth/refresh')).toBe(1);
    });

    it('signs in and out together', async () => {
      const { first, second } = await openTwoTabs();
      await first.session.signOut();
      await messagesDelivered();
      expect(second.session.user()).toBeNull();

      await second.session.signIn('sam', 'right');
      await messagesDelivered();
      expect(first.session.user()?.username).toBe('sam');
    });

    it('does not repeat a request for another user', async () => {
      const { first, second } = await openTwoTabs();
      const request = save(first);
      server.user = 'kim';
      await second.session.signIn('kim', 'right');
      // Depending on the order it went out before the switch, or is refused.
      await request.catch(() => undefined);
      await messagesDelivered();
      expect(first.session.user()?.username).toBe('kim');
      const kim = server.accessToken;
      const saves = server.requests
        .map((url, index) => [url, server.sentTokens[index]])
        .filter(([url]) => url === '/api/posts/p-1/save');
      expect(saves.map(([, token]) => token)).not.toContain(kim);
    });
  });

  it('stores no token and puts none in a URL', async () => {
    const log = vi.spyOn(console, 'log');
    const tab = await openSignedInTab();
    server.accessToken = 'replaced';
    await save(tab);
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    expect(server.requests.join()).not.toMatch(/access-|refresh-\d/);
    expect(log).not.toHaveBeenCalled();
  });
});
