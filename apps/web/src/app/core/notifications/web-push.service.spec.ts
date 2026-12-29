import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideApi } from '../api/provide-api';
import { WebPushService } from './web-push.service';

interface MockNotificationGlobal {
  permission: NotificationPermission;
  requestPermission: ReturnType<typeof vi.fn<() => Promise<NotificationPermission>>>;
}

describe('WebPushService', () => {
  const validKey = 'B' + 'A'.repeat(86);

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
    TestBed.configureTestingModule({
      providers: [provideApi(), provideHttpClientTesting()],
    });
  });

  it('reports insecure context without prompting', async () => {
    const service = TestBed.inject(WebPushService);
    const { notification } = configureBrowser({ secure: false });
    expect(await service.browserState()).toEqual({
      support: 'insecure',
      permission: 'default',
      subscribed: false,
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
    const service = TestBed.inject(WebPushService);
    const http = TestBed.inject(HttpTestingController);
    const unsubscribe = vi.fn(() => Promise.resolve(true));
    const existing = { unsubscribe } as unknown as PushSubscription;
    configureBrowser({ permission: 'granted', existing });

    const promise = service.unsubscribeCurrentBrowser('sub-1');
    await new Promise((resolve) => setTimeout(resolve));
    http
      .expectOne({ method: 'DELETE', url: '/api/users/me/push-subscriptions/sub-1' })
      .flush(null, {
        status: 204,
        statusText: 'No Content',
      });
    await promise;
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
