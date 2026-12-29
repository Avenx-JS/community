import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injectable,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { Subject } from 'rxjs';
import { Api } from '../api/generated/api';
import { ApiConfiguration } from '../api/generated/api-configuration';
import {
  notificationsList,
  NotificationsList$Params,
} from '../api/generated/fn/notifications/notifications-list';
import { notificationsMarkAllRead } from '../api/generated/fn/notifications/notifications-mark-all-read';
import { notificationsRemove } from '../api/generated/fn/notifications/notifications-remove';
import { notificationsRemoveAll } from '../api/generated/fn/notifications/notifications-remove-all';
import { notificationsStreamTicket } from '../api/generated/fn/notifications/notifications-stream-ticket';
import { notificationsUnreadCount } from '../api/generated/fn/notifications/notifications-unread-count';
import { notificationsUpdate } from '../api/generated/fn/notifications/notifications-update';
import {
  DeleteAllNotificationsResponse,
  NotificationListResponse,
  NotificationResponse,
  ReadAllNotificationsResponse,
} from '../api/generated/models';
import { Session } from '../auth/session';
import { AccountNotices } from '../errors/account-notices';
import { failureOf } from '../errors/api-error';

export type NotificationStreamStatus = 'off' | 'connecting' | 'live' | 'reconnecting';

interface UnreadCountPayload {
  unread: number;
}

interface StreamEndPayload {
  reason: 'session_ended' | 'replaced' | 'shutdown';
}

const INITIAL_RETRY_MS = 2_000;
const MAX_RETRY_MS = 30_000;

function parseJson(raw: unknown): unknown {
  if (typeof raw !== 'string') {
    return null;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function isUnreadCountPayload(value: unknown): value is UnreadCountPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    'unread' in value &&
    typeof value.unread === 'number' &&
    Number.isFinite(value.unread) &&
    value.unread >= 0
  );
}

function isStreamEndPayload(value: unknown): value is StreamEndPayload {
  if (typeof value !== 'object' || value === null || !('reason' in value)) {
    return false;
  }
  return (
    value.reason === 'session_ended' || value.reason === 'replaced' || value.reason === 'shutdown'
  );
}

function isNotificationResponse(value: unknown): value is NotificationResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'type' in value &&
    typeof value.type === 'string' &&
    'subject_type' in value &&
    typeof value.subject_type === 'string' &&
    'subject_id' in value &&
    typeof value.subject_id === 'string' &&
    'created_at' in value &&
    typeof value.created_at === 'string'
  );
}

/**
 * Tracks the signed-in user's unread count, maintains the authenticated SSE
 * stream via single-use stream tickets, and wraps inbox mutations.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly api = inject(Api);
  private readonly apiConfig = inject(ApiConfiguration);
  private readonly session = inject(Session);
  private readonly notices = inject(AccountNotices);
  private readonly document = inject(DOCUMENT);
  private readonly inBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly unreadState = signal(0);
  private readonly streamStatusState = signal<NotificationStreamStatus>('off');
  private readonly incomingSubject = new Subject<NotificationResponse>();

  readonly unreadCount = this.unreadState.asReadonly();
  readonly streamStatus = this.streamStatusState.asReadonly();
  readonly incoming = this.incomingSubject.asObservable();

  private source: EventSource | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelayMs = INITIAL_RETRY_MS;
  private epoch = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.epoch += 1;
      this.teardownStream();
      this.incomingSubject.complete();
    });

    effect(() => {
      const user = this.session.user();
      const restricted = this.notices.restriction() !== null;
      untracked(() => {
        this.epoch += 1;
        this.teardownStream();
        if (!user || !this.inBrowser) {
          this.unreadState.set(0);
          return;
        }
        const currentEpoch = this.epoch;
        void this.refreshUnreadCount(currentEpoch);
        if (!restricted) {
          void this.connectStream(currentEpoch, false);
        }
      });
    });
  }

  async refreshUnreadCount(expectedEpoch = this.epoch): Promise<void> {
    if (!this.inBrowser || !this.session.user()) {
      return;
    }
    try {
      const response = await this.api.invoke(notificationsUnreadCount);
      if (
        this.epoch === expectedEpoch &&
        this.session.user() &&
        typeof response.unread === 'number' &&
        Number.isFinite(response.unread) &&
        response.unread >= 0
      ) {
        this.unreadState.set(response.unread);
      }
    } catch {
      // Background badge refresh: never interrupt the active page.
    }
  }

  list(params: NotificationsList$Params): Promise<NotificationListResponse> {
    return this.api.invoke(notificationsList, params);
  }

  async setRead(
    id: string,
    read: boolean,
    previousReadAt: string | null,
  ): Promise<NotificationResponse> {
    const updated = await this.api.invoke(notificationsUpdate, { id, body: { read } });
    if (previousReadAt === null && updated.read_at !== null) {
      this.unreadState.update((count) => Math.max(0, count - 1));
    } else if (previousReadAt !== null && updated.read_at === null) {
      this.unreadState.update((count) => count + 1);
    }
    return updated;
  }

  async dismiss(id: string, wasUnread: boolean): Promise<void> {
    await this.api.invoke(notificationsRemove, { id });
    if (wasUnread) {
      this.unreadState.update((count) => Math.max(0, count - 1));
    }
  }

  async markAllRead(): Promise<ReadAllNotificationsResponse> {
    const result = await this.api.invoke(notificationsMarkAllRead, { body: {} });
    this.unreadState.set(0);
    return result;
  }

  async clearAll(): Promise<DeleteAllNotificationsResponse> {
    const result = await this.api.invoke(notificationsRemoveAll, { body: {} });
    this.unreadState.set(0);
    return result;
  }

  reconnect(): void {
    if (!this.inBrowser || !this.session.user() || this.notices.restriction()) {
      return;
    }
    this.epoch += 1;
    this.teardownStream();
    this.retryDelayMs = INITIAL_RETRY_MS;
    void this.connectStream(this.epoch, false);
  }

  private async connectStream(expectedEpoch: number, isRetry: boolean): Promise<void> {
    const EventSourceCtor = this.document.defaultView?.EventSource;
    if (!EventSourceCtor || !this.session.user() || this.notices.restriction()) {
      this.streamStatusState.set('off');
      return;
    }

    this.streamStatusState.set(isRetry ? 'reconnecting' : 'connecting');
    let ticket: string;
    try {
      const minted = await this.api.invoke(notificationsStreamTicket);
      ticket = minted.ticket;
    } catch (error) {
      if (this.epoch !== expectedEpoch) {
        return;
      }
      const failure = failureOf(error);
      if (
        failure.kind === 'unauthenticated' ||
        failure.kind === 'restricted' ||
        failure.kind === 'forbidden'
      ) {
        this.streamStatusState.set('off');
        return;
      }
      const retryMs =
        failure.kind === 'rate-limited' && failure.retryAfterSeconds !== null
          ? Math.max(INITIAL_RETRY_MS, failure.retryAfterSeconds * 1_000)
          : undefined;
      this.scheduleReconnect(expectedEpoch, retryMs);
      return;
    }

    if (this.epoch !== expectedEpoch || !this.session.user() || this.notices.restriction()) {
      return;
    }

    const url = `${this.apiConfig.rootUrl}/notifications/stream?ticket=${encodeURIComponent(ticket)}`;
    const source = new EventSourceCtor(url);
    this.source = source;

    source.addEventListener('open', () => {
      if (this.source !== source || this.epoch !== expectedEpoch) {
        return;
      }
      this.retryDelayMs = INITIAL_RETRY_MS;
      this.streamStatusState.set('live');
      if (isRetry) {
        void this.refreshUnreadCount(expectedEpoch);
      }
    });

    source.addEventListener('unread-count', (event: Event) => {
      if (
        this.source !== source ||
        this.epoch !== expectedEpoch ||
        !(event instanceof MessageEvent)
      ) {
        return;
      }
      const payload = parseJson(event.data);
      if (isUnreadCountPayload(payload)) {
        this.unreadState.set(payload.unread);
      }
    });

    source.addEventListener('notification', (event: Event) => {
      if (
        this.source !== source ||
        this.epoch !== expectedEpoch ||
        !(event instanceof MessageEvent)
      ) {
        return;
      }
      const payload = parseJson(event.data);
      if (isNotificationResponse(payload)) {
        this.incomingSubject.next(payload);
      }
    });

    source.addEventListener('end', (event: Event) => {
      if (this.source !== source || this.epoch !== expectedEpoch) {
        return;
      }
      const payload = event instanceof MessageEvent ? parseJson(event.data) : null;
      this.closeSource();
      if (isStreamEndPayload(payload) && payload.reason === 'shutdown') {
        this.scheduleReconnect(expectedEpoch);
        return;
      }
      if (isStreamEndPayload(payload) && payload.reason === 'session_ended') {
        // Often only the access token has expired or been replaced, and a new
        // ticket continues the stream. If the session is over, the 401 for the
        // ticket signs this tab out now, not only on the next action.
        void this.connectStream(expectedEpoch, true);
        return;
      }
      // Do not loop on 'replaced': another tab took the slot.
      this.streamStatusState.set('off');
    });

    source.addEventListener('error', () => {
      if (this.source !== source || this.epoch !== expectedEpoch) {
        return;
      }
      // Tickets are single-use: close immediately instead of letting EventSource
      // retry the consumed ticket URL forever, and mint a fresh one.
      this.closeSource();
      this.scheduleReconnect(expectedEpoch);
    });
  }

  private scheduleReconnect(expectedEpoch: number, overrideMs?: number): void {
    if (this.epoch !== expectedEpoch || !this.session.user() || this.notices.restriction()) {
      this.streamStatusState.set('off');
      return;
    }
    this.clearRetryTimer();
    const delay = overrideMs ?? this.retryDelayMs;
    this.retryDelayMs = Math.min(this.retryDelayMs * 2, MAX_RETRY_MS);
    this.streamStatusState.set('reconnecting');
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.epoch === expectedEpoch) {
        void this.connectStream(expectedEpoch, true);
      }
    }, delay);
  }

  private teardownStream(): void {
    this.clearRetryTimer();
    this.closeSource();
    this.retryDelayMs = INITIAL_RETRY_MS;
    this.streamStatusState.set('off');
  }

  private closeSource(): void {
    this.source?.close();
    this.source = null;
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
}
