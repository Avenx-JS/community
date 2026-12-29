import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import {
  NotificationResponse,
  PushSubscriptionListResponse,
} from '../../core/api/generated/models';
import { AccountNotices } from '../../core/errors/account-notices';
import {
  NotificationsService,
  NotificationStreamStatus,
} from '../../core/notifications/notifications.service';
import { PushBrowserState, WebPushService } from '../../core/notifications/web-push.service';
import { NotificationsPage } from './notifications-page';

@Component({ template: '' })
class PostStub {}

function item(id: string, overrides: Partial<NotificationResponse> = {}): NotificationResponse {
  return {
    id,
    type: 'comment_reply',
    actor_username: 'alex',
    subject_type: 'comment',
    subject_id: `c-${id}`,
    community_id: 'com-1',
    community_name: 'gardening',
    metadata: {
      post_id: 'p-10',
      post_title: 'Composting tips',
      excerpt: `Reply text ${id}`,
    },
    read_at: null,
    created_at: '2026-12-29T01:00:00.000Z',
    ...overrides,
  };
}

function registered(...ids: string[]): PushSubscriptionListResponse {
  return {
    enabled: true,
    public_key: 'B' + 'A'.repeat(86),
    items: ids.map((id) => ({
      id,
      endpoint_origin: 'https://fcm.googleapis.com',
      user_agent: 'Chrome',
      created_at: '2026-12-29T02:00:00.000Z',
      last_success_at: null,
      expires_at: null,
      active: true,
      current: true,
    })),
  };
}

describe('NotificationsPage', () => {
  let incoming: Subject<NotificationResponse>;
  let unreadCount: ReturnType<typeof signal<number>>;
  let streamStatus: ReturnType<typeof signal<NotificationStreamStatus>>;
  let listSpy: ReturnType<typeof vi.fn>;
  let setReadSpy: ReturnType<typeof vi.fn>;
  let dismissSpy: ReturnType<typeof vi.fn>;
  let markAllReadSpy: ReturnType<typeof vi.fn>;
  let clearAllSpy: ReturnType<typeof vi.fn>;
  let reconnectSpy: ReturnType<typeof vi.fn>;
  let pushBrowserState: ReturnType<typeof vi.fn<() => Promise<PushBrowserState>>>;
  let pushListSpy: ReturnType<typeof vi.fn<() => Promise<PushSubscriptionListResponse>>>;
  let pushSubscribeSpy: ReturnType<typeof vi.fn>;
  let pushUnsubscribeSpy: ReturnType<typeof vi.fn>;
  let pushRemoveSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    incoming = new Subject<NotificationResponse>();
    unreadCount = signal(2);
    streamStatus = signal<NotificationStreamStatus>('live');
    listSpy = vi.fn(() =>
      Promise.resolve({
        items: [item('n-1'), item('n-2', { read_at: '2026-12-29T01:30:00.000Z' })],
        page: 1,
        limit: 20,
        total: 2,
      }),
    );
    setReadSpy = vi.fn((id: string, read: boolean) =>
      Promise.resolve(item(id, { read_at: read ? '2026-12-29T02:00:00.000Z' : null })),
    );
    dismissSpy = vi.fn(() => Promise.resolve());
    markAllReadSpy = vi.fn(() => Promise.resolve({ updated: 1 }));
    clearAllSpy = vi.fn(() => Promise.resolve({ deleted: 2 }));
    reconnectSpy = vi.fn();
    pushBrowserState = vi.fn(() =>
      Promise.resolve<PushBrowserState>({
        support: 'ready',
        permission: 'default',
        subscribed: false,
        subscriptionId: null,
      }),
    );
    pushListSpy = vi.fn(() =>
      Promise.resolve<PushSubscriptionListResponse>({
        enabled: true,
        public_key: 'B' + 'A'.repeat(86),
        items: [],
      }),
    );
    pushSubscribeSpy = vi.fn(() =>
      Promise.resolve({
        id: 'sub-1',
        endpoint_origin: 'https://fcm.googleapis.com',
        user_agent: 'Chrome',
        created_at: '2026-12-29T02:00:00.000Z',
        last_success_at: null,
        expires_at: null,
        active: true,
        current: true,
      }),
    );
    pushUnsubscribeSpy = vi.fn(() => Promise.resolve());
    pushRemoveSpy = vi.fn(() => Promise.resolve());

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'notifications', component: NotificationsPage },
          { path: 'posts/:id', component: PostStub },
        ]),
        {
          provide: NotificationsService,
          useValue: {
            unreadCount: unreadCount.asReadonly(),
            streamStatus: streamStatus.asReadonly(),
            incoming: incoming.asObservable(),
            list: listSpy,
            setRead: setReadSpy,
            dismiss: dismissSpy,
            markAllRead: markAllReadSpy,
            clearAll: clearAllSpy,
            reconnect: reconnectSpy,
          },
        },
        {
          provide: WebPushService,
          useValue: {
            browserState: pushBrowserState,
            listSubscriptions: pushListSpy,
            subscribe: pushSubscribeSpy,
            unsubscribeCurrentBrowser: pushUnsubscribeSpy,
            removeSubscription: pushRemoveSpy,
          },
        },
      ],
    });
  });

  async function open(url = '/notifications') {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    const settle = async () => {
      for (let i = 0; i < 4; i += 1) {
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();
      }
    };
    await settle();
    const page = harness.routeNativeElement!;
    const button = (label: string) =>
      [...page.querySelectorAll('button')].find((el) => el.textContent.trim() === label);
    return { harness, page, settle, button };
  }

  it('renders notifications with comment links and live status without auto-requesting push permission', async () => {
    const { page } = await open();
    expect(page.querySelector('h1')?.textContent).toBe('Notifications');
    expect(page.textContent).toContain('Live updates on');
    const links = [...page.querySelectorAll<HTMLAnchorElement>('.target a')];
    expect(links[0].getAttribute('href')).toBe('/posts/p-10#comment-c-n-1');
    expect(pushSubscribeSpy).not.toHaveBeenCalled();
  });

  it('renders untrusted metadata strictly as plain text', async () => {
    listSpy.mockResolvedValueOnce({
      items: [
        item('xss', {
          metadata: {
            post_id: 'p-1',
            post_title: '<b>Title</b>',
            excerpt: '<img src=x onerror=alert(1)>',
          },
        }),
      ],
      page: 1,
      limit: 20,
      total: 1,
    });
    const { page } = await open();
    expect(page.querySelector('b, img')).toBeNull();
    expect(page.textContent).toContain('<b>Title</b>');
    expect(page.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('filters unread notifications via query parameter and updates live on page 1', async () => {
    const { page, settle } = await open('/notifications?filter=unread');
    expect(listSpy).toHaveBeenCalledWith({ read: false, page: 1, limit: 20 });

    incoming.next(item('n-live', { metadata: { post_id: 'p-1', post_title: 'Live post' } }));
    await settle();
    expect(page.textContent).toContain('Live post');
    expect(page.querySelector('[role=status]')?.textContent).toContain('New notification');
  });

  it('shows a notice on page > 1 when a new live notification arrives', async () => {
    const { page, settle } = await open('/notifications?page=2');
    incoming.next(item('n-new'));
    await settle();
    expect(page.textContent).toContain('New notifications arrived.');
  });

  it('marks read, dismisses, marks all read, and clears inbox after confirmation', async () => {
    const { page, button, settle } = await open();

    button('Mark read')!.click();
    await settle();
    expect(setReadSpy).toHaveBeenCalledWith('n-1', true, null);

    button('Dismiss')!.click();
    await settle();
    expect(dismissSpy).toHaveBeenCalledWith('n-1', false);

    button('Mark all read')!.click();
    await settle();
    expect(markAllReadSpy).toHaveBeenCalledTimes(1);

    const dialog = page.querySelector('dialog')!;
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => dialog.removeAttribute('open');

    button('Clear inbox')!.click();
    await settle();
    expect(dialog.hasAttribute('open')).toBe(true);

    const confirmButtons = [...dialog.querySelectorAll('button')];
    confirmButtons.find((el) => el.textContent.trim() === 'Clear inbox')!.click();
    await settle();
    expect(clearAllSpy).toHaveBeenCalledTimes(1);
    expect(page.textContent).toContain('No notifications yet.');
  });

  it('enables and removes Web Push subscriptions only after explicit user action', async () => {
    const { page, button, settle } = await open();
    expect(page.textContent).toContain('Optional:');
    expect(pushSubscribeSpy).not.toHaveBeenCalled();

    pushListSpy.mockResolvedValueOnce({
      enabled: true,
      public_key: 'B' + 'A'.repeat(86),
      items: [
        {
          id: 'sub-1',
          endpoint_origin: 'https://fcm.googleapis.com',
          user_agent: 'Chrome',
          created_at: '2026-12-29T02:00:00.000Z',
          last_success_at: null,
          expires_at: null,
          active: true,
          current: true,
        },
      ],
    });
    pushBrowserState.mockResolvedValueOnce({
      support: 'ready',
      permission: 'granted',
      subscribed: true,
      subscriptionId: 'sub-1',
    });

    button('Enable browser notifications')!.click();
    await settle();
    expect(pushSubscribeSpy).toHaveBeenCalledWith('B' + 'A'.repeat(86));
    expect(page.textContent).toContain('https://fcm.googleapis.com');
    expect(button('Disable on this browser')).toBeDefined();

    button('Remove')!.click();
    await settle();
    expect(pushRemoveSpy).toHaveBeenCalledWith('sub-1');
    // This was the current browser: it must not show as enabled any more.
    expect(button('Disable on this browser')).toBeUndefined();
    expect(button('Enable browser notifications')).toBeDefined();
  });

  it('keeps this browser enabled when another one is removed', async () => {
    pushBrowserState.mockResolvedValue({
      support: 'ready',
      permission: 'granted',
      subscribed: true,
      subscriptionId: 'sub-1',
    });
    pushListSpy.mockResolvedValue(registered('sub-2', 'sub-1'));
    const { button, settle } = await open();

    button('Remove')!.click();
    await settle();
    expect(pushRemoveSpy).toHaveBeenCalledWith('sub-2');
    expect(button('Disable on this browser')).toBeDefined();
  });

  it('does not show this browser as enabled when the API no longer has its record', async () => {
    pushBrowserState.mockResolvedValue({
      support: 'ready',
      permission: 'granted',
      subscribed: true,
      subscriptionId: 'sub-1',
    });
    pushListSpy.mockResolvedValue(registered('sub-2'));
    const { button } = await open();
    expect(button('Enable browser notifications')).toBeDefined();
  });

  it('offers to enable a paused subscription again, and marks it in the list', async () => {
    pushBrowserState.mockResolvedValue({
      support: 'ready',
      permission: 'granted',
      subscribed: true,
      subscriptionId: 'sub-1',
    });
    const server = registered('sub-1');
    pushListSpy.mockResolvedValue({
      ...server,
      items: server.items.map((item) => ({ ...item, active: false, current: false })),
    });
    const { page, button } = await open();
    expect(button('Enable browser notifications')).toBeDefined();
    expect(page.textContent).toContain('Paused until you sign in there again');
  });

  it('stays read-only for restricted accounts and hides write controls and push section', async () => {
    TestBed.inject(AccountNotices).setRestriction({ type: 'ban', expiresAt: null, id: 'r-1' });
    const { page } = await open();
    expect(page.textContent).toContain('while your account is restricted');
    expect(page.textContent).not.toContain('Mark all read');
    expect(page.textContent).not.toContain('Browser notifications');
  });
});
