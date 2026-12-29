import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, resource, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButton } from '@angular/material/button';
import { MatCard } from '@angular/material/card';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  NotificationResponse,
  PushSubscriptionListResponse,
} from '../../core/api/generated/models';
import { AccountNotices } from '../../core/errors/account-notices';
import { describeError } from '../../core/errors/describe-error';
import {
  NotificationPresentation,
  presentNotification,
} from '../../core/notifications/notification-presentation';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { PushBrowserState, WebPushService } from '../../core/notifications/web-push.service';
import { Toasts } from '../../core/toasts/toasts';
import { RelativeTime } from '../../shared/content/relative-time';
import { EmptyState } from '../../shared/states/empty-state';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Badge } from '../../shared/ui/badge';
import { Choice, ChoiceLinks } from '../../shared/ui/choice-links';
import { Dialog } from '../../shared/ui/dialog';
import { Icon, IconName } from '../../shared/ui/icon';
import { Pager } from '../../shared/ui/pager';
import { Skeleton } from '../../shared/ui/skeleton';

const PAGE_SIZE = 20;

const FILTER_CHOICES: readonly Choice[] = [
  { label: 'All', value: 'all' },
  { label: 'Unread', value: 'unread' },
];

const ICONS: Readonly<Record<NotificationResponse['type'], IconName>> = {
  appeal_decided: 'flag',
  comment_reply: 'reply',
  community_moderator_assigned: 'shield_person',
  community_moderator_left: 'shield_person',
  community_ownership_assigned: 'shield_person',
  community_ownership_revoked: 'shield_person',
  community_ownership_transferred: 'shield_person',
  community_post: 'article',
  content_removed: 'delete',
  mention: 'alternate_email',
  modmail_message: 'forum',
  new_follower: 'person_add',
  post_comment: 'forum',
  report_resolved: 'flag',
  restriction_applied: 'warning',
  restriction_lifted: 'check',
};

interface InboxEntry {
  readonly item: NotificationResponse;
  readonly view: NotificationPresentation;
}

/**
 * The signed-in user's notification inbox, live update status, and opt-in
 * browser push controls.
 */
@Component({
  selector: 'app-notifications-page',
  imports: [
    Badge,
    MatButton,
    ChoiceLinks,
    DatePipe,
    Dialog,
    EmptyState,
    ErrorState,
    Icon,
    LoadingState,
    MatCard,
    Pager,
    RelativeTime,
    RouterLink,
    Skeleton,
  ],
  template: `
    <header class="page-head">
      <div class="title-group">
        <h1>Notifications</h1>
        @if (!restricted()) {
          <p class="live-status" [attr.data-status]="notifications.streamStatus()">
            <span class="dot" aria-hidden="true"></span>
            {{ streamLabel() }}
            @if (notifications.streamStatus() === 'off') {
              <button matButton type="button" (click)="notifications.reconnect()">Reconnect</button>
            }
          </p>
        }
      </div>
      @if (!restricted()) {
        <div class="bulk-actions">
          <button
            matButton="outlined"
            type="button"
            [disabled]="busy() || notifications.unreadCount() === 0"
            (click)="markAllRead()"
          >
            <app-icon matButtonIcon name="done_all" />
            Mark all read
          </button>
          <button
            matButton
            type="button"
            [disabled]="busy() || (total() === 0 && notifications.unreadCount() === 0)"
            (click)="confirmClear.set(true)"
          >
            Clear inbox
          </button>
        </div>
      }
    </header>

    <p class="visually-hidden" role="status" aria-live="polite">{{ announcement() }}</p>

    @if (restricted()) {
      <p class="notice">
        You can read your notifications while your account is restricted. Marking read, dismissing,
        clearing, live updates, and browser notifications are unavailable.
      </p>
    }

    <app-choice-links
      label="Show"
      param="filter"
      defaultValue="all"
      [choices]="filterChoices"
      [current]="filter()"
      [reset]="{ page: null }"
    />

    @if (hasNewerOnFirstPage()) {
      <p class="notice">
        New notifications arrived.
        <a
          routerLink="/notifications"
          [queryParams]="{ filter: filter() === 'all' ? null : filter() }"
        >
          View latest
        </a>
      </p>
    }

    @if (actionError(); as error) {
      <app-error-state [error]="error" [retryable]="false" />
    }

    @if (inbox.error(); as error) {
      <app-error-state [error]="describe(error)" (retry)="reload()" />
    } @else if (loaded()) {
      @if (entries().length === 0) {
        <app-empty-state icon="inbox" [message]="emptyMessage()" />
      } @else {
        <ul class="list">
          @for (entry of entries(); track entry.item.id) {
            <li>
              <mat-card appearance="outlined">
                <article class="item" [class.unread]="entry.item.read_at === null">
                  <app-icon class="kind" [name]="iconOf(entry.item)" />
                  <div class="item-main">
                    <div class="item-meta">
                      @if (entry.item.read_at === null) {
                        <app-badge tone="accent">Unread</app-badge>
                      }
                      @if (entry.item.community_name; as community) {
                        <span class="community">c/{{ community }}</span>
                      }
                      <time
                        [attr.datetime]="entry.item.created_at"
                        [title]="entry.item.created_at | date: 'medium'"
                      >
                        {{ entry.item.created_at | relativeTime }}
                      </time>
                    </div>
                    <p class="summary">{{ entry.view.summary }}</p>
                    @if (entry.view.detail; as detail) {
                      <p class="detail">{{ detail }}</p>
                    }
                    @if (entry.view.note; as note) {
                      <p class="note">{{ note }}</p>
                    }
                    @if (entry.view.link; as link) {
                      <p class="target">
                        <a
                          [routerLink]="link.commands"
                          [fragment]="link.fragment"
                          (click)="openLink($event, entry.item)"
                        >
                          {{ link.label }}
                        </a>
                      </p>
                    }
                  </div>
                  @if (!restricted()) {
                    <div class="item-actions">
                      <button
                        matButton
                        type="button"
                        [disabled]="pendingId() === entry.item.id"
                        (click)="toggleRead(entry.item)"
                      >
                        {{ entry.item.read_at === null ? 'Mark read' : 'Mark unread' }}
                      </button>
                      <button
                        matButton
                        type="button"
                        [disabled]="pendingId() === entry.item.id"
                        (click)="dismiss(entry.item)"
                      >
                        Dismiss
                      </button>
                    </div>
                  }
                </article>
              </mat-card>
            </li>
          }
        </ul>
        <app-pager [page]="page()" [total]="total()" [size]="pageSize" />
      }
    } @else {
      <app-loading-state label="Loading notifications…">
        <app-skeleton [lines]="3" />
        <app-skeleton [lines]="3" />
        <app-skeleton [lines]="3" />
      </app-loading-state>
    }

    @if (!restricted()) {
      <mat-card class="push-card" appearance="outlined">
        <section class="stack" aria-labelledby="push-heading">
          <h2 id="push-heading">Browser notifications</h2>
          @if (pushError(); as error) {
            <app-error-state [error]="error" [retryable]="false" />
          }
          @if (pushLoading()) {
            <app-loading-state label="Checking browser notification settings…">
              <app-skeleton [lines]="2" />
            </app-loading-state>
          } @else if (pushBrowser().support === 'insecure') {
            <p class="muted">HTTPS is required to turn on browser notifications.</p>
          } @else if (pushBrowser().support === 'unsupported') {
            <p class="muted">This browser does not support Web Push notifications.</p>
          } @else if (pushServer(); as server) {
            @if (!server.enabled || !server.public_key) {
              <p class="muted">Browser notifications are not configured on this server.</p>
            } @else {
              @if (pushBrowser().permission === 'denied') {
                <p class="muted">
                  Notifications are blocked in your browser settings. Allow them there if you want
                  browser notifications.
                </p>
              } @else if (pushBrowser().subscribed) {
                <p class="muted">Browser notifications are enabled on this browser.</p>
                <div>
                  <button
                    matButton="outlined"
                    type="button"
                    [disabled]="pushBusy()"
                    (click)="disablePush()"
                  >
                    Disable on this browser
                  </button>
                </div>
              } @else {
                <p class="muted">
                  Optional: get notified about replies, mentions, and updates when this tab is
                  closed. Your browser only asks for permission when you turn this on.
                </p>
                <div>
                  <button
                    matButton="filled"
                    type="button"
                    [disabled]="pushBusy()"
                    (click)="enablePush(server.public_key)"
                  >
                    Enable browser notifications
                  </button>
                </div>
              }
            }

            @if (server.items.length > 0) {
              <div class="devices">
                <h3>Registered browsers</h3>
                <ul class="device-list">
                  @for (subscription of server.items; track subscription.id) {
                    <li>
                      <app-icon name="devices" />
                      <div class="device-meta">
                        <span class="device-name">
                          {{ subscription.user_agent || 'Registered browser' }}
                        </span>
                        <span class="muted">
                          {{ subscription.endpoint_origin }} · Added
                          {{ subscription.created_at | date: 'mediumDate' }}
                          @if (!subscription.active) {
                            · Paused until you sign in there again
                          }
                        </span>
                      </div>
                      <button
                        matButton
                        type="button"
                        [disabled]="pushBusy()"
                        (click)="removeDevice(subscription.id)"
                      >
                        Remove
                      </button>
                    </li>
                  }
                </ul>
              </div>
            }
          }
        </section>
      </mat-card>
    }

    <app-dialog heading="Clear all notifications?" [(open)]="confirmClear">
      <p>
        Every notification in your inbox—read and unread, including any hidden by a block—will be
        deleted permanently. This cannot be undone.
      </p>
      <button dialogAction matButton type="button" (click)="confirmClear.set(false)">Cancel</button>
      <button
        dialogAction
        matButton="filled"
        class="danger"
        type="button"
        [disabled]="busy()"
        (click)="clearInbox()"
      >
        Clear inbox
      </button>
    </app-dialog>
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
      max-inline-size: 50rem;
      margin-inline: auto;
    }
    .page-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3) var(--space-4);
    }
    .live-status {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    .dot {
      inline-size: 0.5rem;
      block-size: 0.5rem;
      border-radius: 50%;
      background: var(--mat-sys-outline);
    }
    .live-status[data-status='live'] .dot {
      background: light-dark(#1a8245, #6fd495);
    }
    .bulk-actions,
    .item-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
    }
    .list,
    .device-list {
      display: grid;
      gap: var(--space-3);
      padding: 0;
      list-style: none;
    }
    .item {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: var(--space-2) var(--space-4);
      padding: var(--space-4);
      border-radius: inherit;
    }
    .item.unread {
      background: color-mix(in srgb, var(--mat-sys-primary) 7%, transparent);
    }
    .kind {
      align-self: start;
      padding: 0.625rem;
      border-radius: 50%;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .unread .kind {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .item-main {
      display: grid;
      gap: var(--space-1);
    }
    .item-actions {
      grid-column: 2;
      margin-inline-start: calc(-1 * var(--space-3));
    }
    .item-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    .community,
    .summary {
      font-weight: 600;
    }
    .detail,
    .note,
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .detail,
    .note {
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    .push-card {
      margin-block-start: var(--space-8);
      padding: var(--space-6);
    }
    .devices {
      display: grid;
      gap: var(--space-3);
    }
    .device-list li {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding-block-start: var(--space-3);
      border-block-start: 1px solid var(--mat-sys-outline-variant);
    }
    .device-meta {
      display: grid;
      flex: 1;
      min-inline-size: 0;
      font-size: 0.9375rem;
    }
    .device-name {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    @media (min-width: 48rem) {
      .item {
        grid-template-columns: auto minmax(0, 1fr) auto;
      }
      .item-actions {
        grid-column: 3;
        align-items: start;
      }
    }
  `,
})
export class NotificationsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly notices = inject(AccountNotices);
  private readonly toasts = inject(Toasts);
  private readonly webPush = inject(WebPushService);
  protected readonly notifications = inject(NotificationsService);
  protected readonly describe = describeError;

  protected readonly pageSize = PAGE_SIZE;
  protected readonly filterChoices = FILTER_CHOICES;

  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly filter = computed<'all' | 'unread'>(() =>
    this.query().get('filter') === 'unread' ? 'unread' : 'all',
  );
  protected readonly page = computed(() => {
    const raw = Number(this.query().get('page'));
    return Number.isInteger(raw) && raw > 0 ? raw : 1;
  });
  protected readonly restricted = computed(() => this.notices.restriction() !== null);

  protected readonly items = signal<readonly NotificationResponse[]>([]);
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly hasNewerOnFirstPage = signal(false);
  protected readonly busy = signal(false);
  protected readonly pendingId = signal<string | null>(null);
  protected readonly confirmClear = signal(false);
  protected readonly actionError = signal<ErrorDescription | null>(null);
  protected readonly announcement = signal('');

  protected readonly pushBrowser = signal<PushBrowserState>({
    support: 'unsupported',
    permission: 'default',
    subscribed: false,
    subscriptionId: null,
  });
  protected readonly pushServer = signal<PushSubscriptionListResponse | null>(null);
  protected readonly pushLoading = signal(true);
  protected readonly pushBusy = signal(false);
  protected readonly pushError = signal<ErrorDescription | null>(null);

  protected readonly entries = computed<readonly InboxEntry[]>(() =>
    this.items().map((item) => ({ item, view: presentNotification(item) })),
  );

  protected readonly emptyMessage = computed(() =>
    this.filter() === 'unread' ? 'You are all caught up.' : 'No notifications yet.',
  );

  protected readonly streamLabel = computed(() => {
    switch (this.notifications.streamStatus()) {
      case 'live':
        return 'Live updates on';
      case 'connecting':
        return 'Connecting to live updates…';
      case 'reconnecting':
        return 'Reconnecting to live updates…';
      case 'off':
        return 'Live updates paused';
    }
  });

  protected readonly inbox = resource({
    params: () => ({
      filter: this.filter(),
      page: this.page(),
    }),
    loader: ({ params }) =>
      this.notifications.list({
        read: params.filter === 'unread' ? false : undefined,
        page: params.page,
        limit: PAGE_SIZE,
      }),
  });

  constructor() {
    effect(() => {
      if (this.inbox.isLoading()) {
        this.loaded.set(false);
        return;
      }
      if (this.inbox.hasValue()) {
        const result = this.inbox.value();
        untracked(() => {
          this.items.set(result.items);
          this.total.set(result.total);
          this.hasNewerOnFirstPage.set(false);
          this.loaded.set(true);
        });
      }
    });

    this.notifications.incoming.pipe(takeUntilDestroyed()).subscribe((incoming) => {
      const matchesFilter = this.filter() === 'all' || incoming.read_at === null;
      if (!matchesFilter) {
        return;
      }
      const view = presentNotification(incoming);
      this.announcement.set(`New notification: ${view.summary}`);
      if (this.page() !== 1) {
        this.hasNewerOnFirstPage.set(true);
        return;
      }
      const existing = this.items();
      if (existing.some((item) => item.id === incoming.id)) {
        return;
      }
      this.items.set([incoming, ...existing]);
      this.total.update((count) => count + 1);
    });

    effect(() => {
      const restricted = this.restricted();
      untracked(() => {
        if (!restricted) {
          void this.loadPushState();
        } else {
          this.pushLoading.set(false);
        }
      });
    });
  }

  protected iconOf({ type }: NotificationResponse): IconName {
    // A newer API may know more types.
    return ICONS[type] ?? 'info';
  }

  protected reload(): void {
    this.actionError.set(null);
    this.inbox.reload();
  }

  protected openLink(event: MouseEvent, item: NotificationResponse): void {
    if (
      item.read_at !== null ||
      this.restricted() ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    void this.notifications.setRead(item.id, true, item.read_at).catch(() => undefined);
  }

  protected async toggleRead(item: NotificationResponse): Promise<void> {
    if (this.pendingId() !== null || this.restricted()) {
      return;
    }
    this.actionError.set(null);
    this.pendingId.set(item.id);
    try {
      const markRead = item.read_at === null;
      const updated = await this.notifications.setRead(item.id, markRead, item.read_at);
      if (this.filter() === 'unread' && updated.read_at !== null) {
        this.items.update((list) => list.filter((entry) => entry.id !== item.id));
        this.total.update((count) => Math.max(0, count - 1));
      } else {
        this.items.update((list) => list.map((entry) => (entry.id === item.id ? updated : entry)));
      }
      this.announcement.set(markRead ? 'Marked as read.' : 'Marked as unread.');
    } catch (error) {
      this.actionError.set(describeError(error));
    } finally {
      this.pendingId.set(null);
    }
  }

  protected async dismiss(item: NotificationResponse): Promise<void> {
    if (this.pendingId() !== null || this.restricted()) {
      return;
    }
    this.actionError.set(null);
    this.pendingId.set(item.id);
    try {
      await this.notifications.dismiss(item.id, item.read_at === null);
      this.items.update((list) => list.filter((entry) => entry.id !== item.id));
      this.total.update((count) => Math.max(0, count - 1));
      this.toasts.show('Notification dismissed.');
    } catch (error) {
      this.actionError.set(describeError(error));
    } finally {
      this.pendingId.set(null);
    }
  }

  protected async markAllRead(): Promise<void> {
    if (this.busy() || this.restricted()) {
      return;
    }
    this.actionError.set(null);
    this.busy.set(true);
    try {
      await this.notifications.markAllRead();
      if (this.filter() === 'unread') {
        this.items.set([]);
        this.total.set(0);
      } else {
        const now = new Date().toISOString();
        this.items.update((list) =>
          list.map((entry) => (entry.read_at === null ? { ...entry, read_at: now } : entry)),
        );
      }
      this.toasts.show('All notifications marked as read.');
    } catch (error) {
      this.actionError.set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async clearInbox(): Promise<void> {
    if (this.busy() || this.restricted()) {
      return;
    }
    this.actionError.set(null);
    this.busy.set(true);
    try {
      await this.notifications.clearAll();
      this.confirmClear.set(false);
      this.items.set([]);
      this.total.set(0);
      this.hasNewerOnFirstPage.set(false);
      this.toasts.show('Inbox cleared.');
    } catch (error) {
      this.confirmClear.set(false);
      this.actionError.set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async enablePush(publicKey: string): Promise<void> {
    if (this.pushBusy() || this.restricted()) {
      return;
    }
    this.pushError.set(null);
    this.pushBusy.set(true);
    try {
      const saved = await this.webPush.subscribe(publicKey);
      if (!saved) {
        this.pushBrowser.set(await this.webPush.browserState());
        return;
      }
      await this.loadPushState();
      this.toasts.show('Browser notifications enabled.');
    } catch (error) {
      this.pushError.set(describePushError(error));
    } finally {
      this.pushBusy.set(false);
    }
  }

  protected async disablePush(): Promise<void> {
    if (this.pushBusy() || this.restricted()) {
      return;
    }
    this.pushError.set(null);
    this.pushBusy.set(true);
    try {
      await this.webPush.unsubscribeCurrentBrowser();
      await this.loadPushState();
      this.toasts.show('Browser notifications disabled on this browser.');
    } catch (error) {
      this.pushError.set(describePushError(error));
    } finally {
      this.pushBusy.set(false);
    }
  }

  protected async removeDevice(id: string): Promise<void> {
    if (this.pushBusy() || this.restricted()) {
      return;
    }
    this.pushError.set(null);
    this.pushBusy.set(true);
    try {
      await this.webPush.removeSubscription(id);
      if (this.pushBrowser().subscriptionId === id) {
        this.pushBrowser.update(notSubscribed);
      }
      this.pushServer.update((server) =>
        server ? { ...server, items: server.items.filter((item) => item.id !== id) } : server,
      );
      this.toasts.show('Browser removed.');
    } catch (error) {
      this.pushError.set(describeError(error));
    } finally {
      this.pushBusy.set(false);
    }
  }

  private async loadPushState(): Promise<void> {
    this.pushLoading.set(true);
    this.pushError.set(null);
    try {
      const browser = await this.webPush.browserState();
      const server = browser.support === 'ready' ? await this.webPush.listSubscriptions() : null;
      // The record may be gone, such as after removing it from another browser,
      // or still paused, if it could not be resumed. Enabling it does both.
      const registered = server?.items.some(
        ({ id, active }) => active && id === browser.subscriptionId,
      );
      this.pushBrowser.set(registered ? browser : notSubscribed(browser));
      this.pushServer.set(server);
    } catch (error) {
      this.pushError.set(describePushError(error));
    } finally {
      this.pushLoading.set(false);
    }
  }
}

function notSubscribed(browser: PushBrowserState): PushBrowserState {
  return { ...browser, subscribed: false, subscriptionId: null };
}

function describePushError(error: unknown): ErrorDescription {
  if (error instanceof Error && error.message.includes('incomplete push subscription')) {
    return { message: error.message, canRetry: false };
  }
  return describeError(error);
}
