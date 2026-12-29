import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DOCUMENT } from '@angular/core';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideApi } from '../api/provide-api';
import { Session } from '../auth/session';
import { WebPushService } from './web-push.service';

interface MockNotificationGlobal {
  permission: NotificationPermission;
  requestPermission: ReturnType<typeof vi.fn<() => Promise<NotificationPermission>>>;
}

describe('WebPushService', () => {
  const validKey = 'B' + 'A'.repeat(86);
  const user = signal<{ id: string; username: string } | null>(null);

  function configureBrowser(options: {
    secure?: boolean;
    permission?: NotificationPermission;
    existing?: PushSubscription | null;
    registered?: PushSubscription | null;
  }) {
    const view = TestBed.inject(DOCUMENT).defaultView!;
    const notification: MockNotificationGlobal = {
      permission: options.permission ?? 'default',
      requestPermission: vi.fn(() => Promise.resolve('granted' as NotificationPermission)),
    };
    const unsubscribe = vi.fn(() => Promise.resolve(true));
    const subscription =
      options.registered ??
      ({
        toJSON: () => ({
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
          keys: { p256dh: 'p256dhKey', auth: 'authKey' },
          expirationTime: null,
        }),
        unsubscribe,
      } as unknown as PushSubscription);
    const pushManager = {
      getSubscription: vi.fn(() => Promise.resolve(options.existing ?? null)),
      subscribe: vi.fn(() => Promise.resolve(subscription)),
    };
    const registration = { pushManager };
    const serviceWorker = {
      getRegistration: vi.fn(() => Promise.resolve(options.existing ? registration : undefined)),
      register: vi.fn(() => Promise.resolve(registration)),
    };
    Object.defineProperty(view, 'isSecureContext', {
      value: options.secure ?? true,
      configurable: true,
    });
    Object.defineProperty(view, 'Notification', {
      value: notification,
      configurable: true,
    });
    Object.defineProperty(view, 'PushManager', {
      value: function PushManager() {
        return undefined;
      },
      configurable: true,
    });
    Object.defineProperty(view.navigator, 'serviceWorker', {
      value: serviceWorker,
      configurable: true,
    });
    return { notification, pushManager, serviceWorker, unsubscribe };
  }

  beforeEach(() => {
    localStorage.clear();
    user.set({ id: 'u-1', username: 'sam' });
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        {
          provide: Session,
          useValue: { user, credential: () => Promise.resolve(null) },
        },
      ],
    });
  });

  const turn = () => new Promise((resolve) => setTimeout(resolve));

  /** A browser that u-1 has registered as sub-1. */
  async function subscribedBrowser() {
    const service = TestBed.inject(WebPushService);
    const http = TestBed.inject(HttpTestingController);
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
    let current: PushSubscription | null = null;
    const unsubscribe = vi.fn(() => {
      current = null;
      return Promise.resolve(true);
    });
    const subscription = {
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: 'p256dhKey', auth: 'authKey' } }),
      unsubscribe,
    } as unknown as PushSubscription;
    const { pushManager } = configureBrowser({
      permission: 'granted',
      existing: subscription,
      registered: subscription,
    });
    current = subscription;
    pushManager.getSubscription.mockImplementation(() => Promise.resolve(current));

    const saved = service.subscribe(validKey);
    await turn();
    http
      .expectOne({ method: 'POST', url: '/api/users/me/push-subscriptions' })
      .flush({ id: 'sub-1' });
    await saved;
    return { service, http, unsubscribe };
  }

  const removal = { method: 'DELETE', url: '/api/users/me/push-subscriptions/sub-1' };

  it('reports insecure context without prompting', async () => {
    const service = TestBed.inject(WebPushService);
    const { notification } = configureBrowser({ secure: false });
    expect(await service.browserState()).toEqual({
      support: 'insecure',
      permission: 'default',
      subscribed: false,
      subscriptionId: null,
    });
    expect(notification.requestPermission).not.toHaveBeenCalled();
  });

  it('does not register a service worker or call the API when the user declines permission', async () => {
    const service = TestBed.inject(WebPushService);
    const http = TestBed.inject(HttpTestingController);
    const { notification, serviceWorker } = configureBrowser({ permission: 'default' });
    notification.requestPermission.mockResolvedValueOnce('denied');

    const saved = await service.subscribe(validKey);
    expect(saved).toBeNull();
    expect(notification.requestPermission).toHaveBeenCalledTimes(1);
    expect(serviceWorker.register).not.toHaveBeenCalled();
    http.expectNone('/api/users/me/push-subscriptions');
  });

  it('registers the service worker, subscribes, and posts the subscription after permission is granted', async () => {
    const service = TestBed.inject(WebPushService);
    const http = TestBed.inject(HttpTestingController);
    const { notification, serviceWorker, pushManager } = configureBrowser({
      permission: 'default',
    });

    const promise = service.subscribe(validKey);
    await new Promise((resolve) => setTimeout(resolve));
    const request = http.expectOne({ method: 'POST', url: '/api/users/me/push-subscriptions' });
    expect(request.request.body).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: { p256dh: 'p256dhKey', auth: 'authKey' },
      expirationTime: null,
    });
    request.flush({
      id: 'sub-1',
      endpoint_origin: 'https://fcm.googleapis.com',
      user_agent: 'Chrome',
      created_at: '2026-12-29T01:00:00.000Z',
      last_success_at: null,
      expires_at: null,
    });

    const saved = await promise;
    expect(saved?.id).toBe('sub-1');
    expect(notification.requestPermission).toHaveBeenCalledTimes(1);
    expect(serviceWorker.register).toHaveBeenCalledWith('/push-sw.js');
    expect(pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true }),
    );
  });

  it('unsubscribes locally and deletes the server record', async () => {
    const { service, http, unsubscribe } = await subscribedBrowser();
    expect(await service.browserState()).toMatchObject({
      subscribed: true,
      subscriptionId: 'sub-1',
    });

    const done = service.unsubscribeCurrentBrowser();
    await turn();
    http.expectOne(removal).flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(await service.browserState()).toMatchObject({ subscribed: false });
  });

  it('stays subscribed when the API cannot remove the record', async () => {
    const { service, http, unsubscribe } = await subscribedBrowser();
    const done = service.unsubscribeCurrentBrowser();
    await turn();
    http.expectOne(removal).flush(null, { status: 500, statusText: 'Server Error' });
    await expect(done).rejects.toThrow();
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(await service.browserState()).toMatchObject({ subscribed: true });
  });

  it('unsubscribes when the record is already gone', async () => {
    const { service, http, unsubscribe } = await subscribedBrowser();
    const done = service.unsubscribeCurrentBrowser();
    await turn();
    http.expectOne(removal).flush(null, { status: 404, statusText: 'Not Found' });
    await done;
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('does not count the subscription of another account as its own', async () => {
    const { service } = await subscribedBrowser();
    user.set({ id: 'u-2', username: 'alex' });
    expect(await service.browserState()).toMatchObject({
      subscribed: false,
      subscriptionId: null,
    });
  });

  it('unsubscribes this browser when it is removed from the list', async () => {
    const { service, http, unsubscribe } = await subscribedBrowser();
    const done = service.removeSubscription('sub-1');
    await turn();
    http.expectOne(removal).flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('leaves this browser alone when another one is removed from the list', async () => {
    const { service, http, unsubscribe } = await subscribedBrowser();
    const done = service.removeSubscription('sub-2');
    await turn();
    http
      .expectOne({ method: 'DELETE', url: '/api/users/me/push-subscriptions/sub-2' })
      .flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(await service.browserState()).toMatchObject({ subscribed: true });
  });

  it('releases the browser before signing out, even if the API fails', async () => {
    const { service, http, unsubscribe } = await subscribedBrowser();
    const done = service.releaseBrowser();
    await turn();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    http.expectOne(removal).flush(null, { status: 500, statusText: 'Server Error' });
    await expect(done).resolves.toBeUndefined();
    expect(localStorage).toHaveLength(0);
  });

  describe('when the session ends without signing out', () => {
    async function sessionChange(change: () => void) {
      change();
      TestBed.tick();
      await turn();
    }

    const list = { method: 'GET', url: '/api/users/me/push-subscriptions' };
    const register = { method: 'POST', url: '/api/users/me/push-subscriptions' };
    const listed = (...items: object[]) => ({ enabled: true, public_key: validKey, items });

    async function signInAgain() {
      const browser = await subscribedBrowser();
      await sessionChange(() => user.set(null));
      await sessionChange(() => user.set({ id: 'u-1', username: 'sam' }));
      return browser;
    }

    it('keeps the subscription, which the API has paused, while nobody is signed in', async () => {
      const { http, unsubscribe } = await subscribedBrowser();
      await sessionChange(() => user.set(null));
      expect(unsubscribe).not.toHaveBeenCalled();
      http.verify();
    });

    it('resumes it without asking when the same account signs in again', async () => {
      const { service, http, unsubscribe } = await signInAgain();
      http.expectOne(list).flush(listed({ id: 'sub-1', active: false, current: false }));
      await turn();
      const request = http.expectOne(register);
      expect(request.request.body).toMatchObject({
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      });
      request.flush({ id: 'sub-1' });
      expect(await service.browserState()).toMatchObject({ subscribed: true });
      expect(unsubscribe).not.toHaveBeenCalled();
    });

    it('has nothing to do when it belongs to the current session', async () => {
      const { http, unsubscribe } = await signInAgain();
      http.expectOne(list).flush(listed({ id: 'sub-1', active: true, current: true }));
      await turn();
      http.verify();
      expect(unsubscribe).not.toHaveBeenCalled();
    });

    it('does not resume a subscription that was removed meanwhile', async () => {
      const { http, unsubscribe } = await signInAgain();
      http.expectOne(list).flush(listed({ id: 'sub-2', active: true, current: false }));
      await turn();
      http.verify();
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(localStorage).toHaveLength(0);
    });

    it('does not resume it when the browser is signed out meanwhile', async () => {
      const { service, http } = await signInAgain();
      const pending = http.expectOne(list);
      const released = service.releaseBrowser();
      await turn();
      http.expectOne(removal).flush(null, { status: 204, statusText: 'No Content' });
      await released;
      pending.flush(listed({ id: 'sub-1', active: false, current: false }));
      await turn();
      http.verify();
    });

    it('stays subscribed when the API cannot be reached', async () => {
      const { service, http, unsubscribe } = await signInAgain();
      http.expectOne(list).flush(null, { status: 500, statusText: 'Server Error' });
      expect(await service.browserState()).toMatchObject({ subscribed: true });
      expect(unsubscribe).not.toHaveBeenCalled();
    });

    it('unsubscribes when another account signs in', async () => {
      const { http, unsubscribe } = await subscribedBrowser();
      await sessionChange(() => user.set({ id: 'u-2', username: 'alex' }));
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(localStorage).toHaveLength(0);
      http.verify();
    });

    it('tries again later when the browser does not unsubscribe', async () => {
      const { unsubscribe } = await subscribedBrowser();
      unsubscribe.mockRejectedValueOnce(new Error('push service unreachable'));
      await sessionChange(() => user.set({ id: 'u-2', username: 'alex' }));
      expect(localStorage).toHaveLength(1);

      await sessionChange(() => user.set({ id: 'u-3', username: 'kim' }));
      expect(unsubscribe).toHaveBeenCalledTimes(2);
      expect(localStorage).toHaveLength(0);
    });
  });

  it('has nothing to release in a browser that never subscribed', async () => {
    const service = TestBed.inject(WebPushService);
    const { serviceWorker } = configureBrowser({});
    await service.releaseBrowser();
    expect(serviceWorker.register).not.toHaveBeenCalled();
    TestBed.inject(HttpTestingController).verify();
  });
});
