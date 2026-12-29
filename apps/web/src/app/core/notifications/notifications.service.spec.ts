import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DOCUMENT, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NotificationResponse } from '../api/generated/models';
import { provideApi } from '../api/provide-api';
import { Session } from '../auth/session';
import { AccountNotices } from '../errors/account-notices';
import { NotificationsService } from './notifications.service';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  private readonly listeners = new Map<string, Array<(event: Event) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: Event) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string, data?: string): void {
    const event = data === undefined ? new Event(type) : new MessageEvent(type, { data });
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

const sampleNotification: NotificationResponse = {
  id: 'n-42',
  type: 'mention',
  actor_username: 'alex',
  subject_type: 'comment',
  subject_id: 'c-9',
  community_id: 'com-1',
  community_name: 'gardening',
  metadata: { post_id: 'p-3', post_title: 'Seeds', excerpt: 'Hey @sam' },
  read_at: null,
  created_at: '2026-12-29T01:00:00.000Z',
};

describe('NotificationsService', () => {
  const user = signal<{ id: string; username: string } | null>(null);
  let originalEventSource: unknown;

  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    user.set(null);
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        {
          provide: Session,
          useValue: { user, settled: signal(true), restored: () => Promise.resolve() },
        },
      ],
    });
    const view = TestBed.inject(DOCUMENT).defaultView as Window & { EventSource?: unknown };
    originalEventSource = view.EventSource;
    view.EventSource = FakeEventSource;
  });

  afterEach(() => {
    const view = TestBed.inject(DOCUMENT).defaultView as Window & { EventSource?: unknown };
    view.EventSource = originalEventSource;
    vi.useRealTimers();
  });

  async function flushMicrotasks(): Promise<void> {
    for (let i = 0; i < 4; i += 1) {
      await Promise.resolve();
      TestBed.tick();
    }
  }

  it('fetches unread count and opens an authenticated stream on sign-in, then tears down on sign-out', async () => {
    const service = TestBed.inject(NotificationsService);
    const http = TestBed.inject(HttpTestingController);
    const received: NotificationResponse[] = [];
    service.incoming.subscribe((item) => received.push(item));

    user.set({ id: 'u-1', username: 'sam' });
    await flushMicrotasks();

    http.expectOne('/api/notifications/unread-count').flush({ unread: 3 });
    http
      .expectOne({ method: 'POST', url: '/api/notifications/stream-tickets' })
      .flush({ ticket: 'ticket-one', expires_in: 60 });
    await flushMicrotasks();

    expect(service.unreadCount()).toBe(3);
    expect(FakeEventSource.instances).toHaveLength(1);
    const source = FakeEventSource.instances[0];
    expect(source.url).toBe('/api/notifications/stream?ticket=ticket-one');

    source.emit('open');
    expect(service.streamStatus()).toBe('live');

    source.emit('unread-count', JSON.stringify({ unread: 4 }));
    source.emit('notification', JSON.stringify(sampleNotification));
    expect(service.unreadCount()).toBe(4);
    expect(received).toEqual([sampleNotification]);

    user.set(null);
    await flushMicrotasks();
    expect(source.closed).toBe(true);
    expect(service.unreadCount()).toBe(0);
    expect(service.streamStatus()).toBe('off');
  });

  it('does not open the live stream for restricted accounts but still fetches unread count', async () => {
    const service = TestBed.inject(NotificationsService);
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(AccountNotices).setRestriction({
      type: 'suspension',
      expiresAt: null,
      id: 'r-1',
    });

    user.set({ id: 'u-1', username: 'sam' });
    await flushMicrotasks();

    http.expectOne('/api/notifications/unread-count').flush({ unread: 2 });
    http.expectNone('/api/notifications/stream-tickets');
    await flushMicrotasks();
    expect(service.unreadCount()).toBe(2);
    expect(service.streamStatus()).toBe('off');
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('closes immediately on error and reconnects with a fresh ticket', async () => {
    const service = TestBed.inject(NotificationsService);
    const http = TestBed.inject(HttpTestingController);
    user.set({ id: 'u-1', username: 'sam' });
    await flushMicrotasks();

    http.expectOne('/api/notifications/unread-count').flush({ unread: 0 });
    http
      .expectOne({ method: 'POST', url: '/api/notifications/stream-tickets' })
      .flush({ ticket: 'first-ticket', expires_in: 60 });
    await flushMicrotasks();

    const first = FakeEventSource.instances[0];
    first.emit('error');
    expect(first.closed).toBe(true);
    expect(service.streamStatus()).toBe('reconnecting');

    vi.advanceTimersByTime(2_000);
    await flushMicrotasks();

    http
      .expectOne({ method: 'POST', url: '/api/notifications/stream-tickets' })
      .flush({ ticket: 'second-ticket', expires_in: 60 });
    await flushMicrotasks();

    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.instances[1].url).toBe('/api/notifications/stream?ticket=second-ticket');
    FakeEventSource.instances[1].emit('open');
    http.expectOne('/api/notifications/unread-count').flush({ unread: 1 });
    await flushMicrotasks();
    expect(service.unreadCount()).toBe(1);
  });

  it('stops on replaced, and reconnects on shutdown and while the session goes on', async () => {
    const service = TestBed.inject(NotificationsService);
    const http = TestBed.inject(HttpTestingController);
    user.set({ id: 'u-1', username: 'sam' });
    await flushMicrotasks();

    http.expectOne('/api/notifications/unread-count').flush({ unread: 0 });
    http
      .expectOne({ method: 'POST', url: '/api/notifications/stream-tickets' })
      .flush({ ticket: 't-1', expires_in: 60 });
    await flushMicrotasks();

    FakeEventSource.instances[0].emit('end', JSON.stringify({ reason: 'replaced' }));
    expect(FakeEventSource.instances[0].closed).toBe(true);
    expect(service.streamStatus()).toBe('off');
    vi.advanceTimersByTime(60_000);
    http.expectNone('/api/notifications/stream-tickets');

    service.reconnect();
    await flushMicrotasks();
    http
      .expectOne({ method: 'POST', url: '/api/notifications/stream-tickets' })
      .flush({ ticket: 't-2', expires_in: 60 });
    await flushMicrotasks();
    FakeEventSource.instances[1].emit('end', JSON.stringify({ reason: 'shutdown' }));
    expect(service.streamStatus()).toBe('reconnecting');
    vi.advanceTimersByTime(2_000);
    await flushMicrotasks();
    http
      .expectOne({ method: 'POST', url: '/api/notifications/stream-tickets' })
      .flush({ ticket: 't-3', expires_in: 60 });
    await flushMicrotasks();
    expect(FakeEventSource.instances).toHaveLength(3);

    FakeEventSource.instances[2].emit('end', JSON.stringify({ reason: 'session_ended' }));
    expect(service.streamStatus()).toBe('reconnecting');
    // Only the access token had expired: at once, with a new ticket.
    http
      .expectOne({ method: 'POST', url: '/api/notifications/stream-tickets' })
      .flush({ ticket: 't-4', expires_in: 60 });
    await flushMicrotasks();
    expect(FakeEventSource.instances).toHaveLength(4);
    FakeEventSource.instances[3].emit('open');
    expect(service.streamStatus()).toBe('live');
    http.expectOne('/api/notifications/unread-count').flush({ unread: 0 });

    // The session is over: the 401 ends it in this tab.
    FakeEventSource.instances[3].emit('end', JSON.stringify({ reason: 'session_ended' }));
    http
      .expectOne({ method: 'POST', url: '/api/notifications/stream-tickets' })
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    await flushMicrotasks();
    expect(service.streamStatus()).toBe('off');
    vi.advanceTimersByTime(60_000);
    http.expectNone('/api/notifications/stream-tickets');
  });

  it('updates unread count across read, dismiss, markAllRead, and clearAll', async () => {
    const service = TestBed.inject(NotificationsService);
    const http = TestBed.inject(HttpTestingController);
    user.set({ id: 'u-1', username: 'sam' });
    await flushMicrotasks();

    http.expectOne('/api/notifications/unread-count').flush({ unread: 2 });
    http
      .expectOne({ method: 'POST', url: '/api/notifications/stream-tickets' })
      .flush({ ticket: 't-1', expires_in: 60 });
    await flushMicrotasks();

    const readPromise = service.setRead('n-1', true, null);
    const patch = http.expectOne({ method: 'PATCH', url: '/api/notifications/n-1' });
    expect(patch.request.body).toEqual({ read: true });
    patch.flush({ ...sampleNotification, id: 'n-1', read_at: '2026-12-29T02:00:00.000Z' });
    await readPromise;
    expect(service.unreadCount()).toBe(1);

    const dismissPromise = service.dismiss('n-2', true);
    http.expectOne({ method: 'DELETE', url: '/api/notifications/n-2' }).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await dismissPromise;
    expect(service.unreadCount()).toBe(0);

    const unreadPromise = service.setRead('n-1', false, '2026-12-29T02:00:00.000Z');
    http
      .expectOne({ method: 'PATCH', url: '/api/notifications/n-1' })
      .flush({ ...sampleNotification, id: 'n-1', read_at: null });
    await unreadPromise;
    expect(service.unreadCount()).toBe(1);

    const allPromise = service.markAllRead();
    http.expectOne({ method: 'POST', url: '/api/notifications/read-all' }).flush({ updated: 1 });
    await allPromise;
    expect(service.unreadCount()).toBe(0);

    const clearPromise = service.clearAll();
    http.expectOne({ method: 'DELETE', url: '/api/notifications' }).flush({ deleted: 1 });
    await clearPromise;
    expect(service.unreadCount()).toBe(0);
  });
});
