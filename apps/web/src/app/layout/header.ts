import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  NavigationSkipped,
  Params,
  Router,
  RouterLink,
  RouterLinkActive,
} from '@angular/router';
import { MediaUrls } from '../core/api/media-urls';
import { Account } from '../core/auth/account';
import { RETURN_URL } from '../core/auth/return-url';
import { Session } from '../core/auth/session';
import { describeError } from '../core/errors/describe-error';
import { formatUnreadCount } from '../core/notifications/notification-presentation';
import { NotificationsService } from '../core/notifications/notifications.service';
import { WebPushService } from '../core/notifications/web-push.service';
import { Toasts } from '../core/toasts/toasts';
import { ErrorDescription, ErrorState } from '../shared/states/error-state';
import { Avatar } from '../shared/ui/avatar';
import { Button } from '../shared/ui/button';
import { currentUrl } from './current-url';
import { Theme } from './theme';

interface NavigationEntry {
  label: string;
  path: string;
}

/**
 * Navigation, theme and account. On a narrow screen everything but the name of
 * the platform is behind the menu button.
 */
@Component({
  selector: 'app-header',
  imports: [Avatar, Button, ErrorState, RouterLink, RouterLinkActive],
  host: { '(keydown.escape)': 'closeMenu()' },
  template: `
    <header>
      <div class="bar">
        <a class="brand" routerLink="/">
          <img src="favicon.svg" alt="" width="28" height="28" />
          Avenx.js Community
        </a>
        <button
          #toggle
          appButton
          class="toggle"
          type="button"
          aria-controls="menu"
          [attr.aria-expanded]="menuOpen()"
          [attr.aria-label]="menuLabel()"
          (click)="menuOpen.set(!menuOpen())"
        >
          Menu
          @if (session.user() && notifications.unreadCount() > 0) {
            <span class="count" aria-hidden="true">{{ unreadBadge() }}</span>
          }
        </button>
        <div id="menu" class="menu" [class.open]="menuOpen()">
          <nav aria-label="Main">
            <ul>
              @for (entry of entries(); track entry.path) {
                <li>
                  <a
                    routerLinkActive
                    ariaCurrentWhenActive="page"
                    [routerLink]="entry.path"
                    [routerLinkActiveOptions]="{ exact: entry.path === '/' }"
                    >{{ entry.label }}</a
                  >
                </li>
              }
            </ul>
          </nav>
          @if (session.user()) {
            <a
              class="inbox"
              routerLink="/notifications"
              routerLinkActive
              ariaCurrentWhenActive="page"
              [attr.aria-label]="inboxLabel()"
            >
              Notifications
              @if (notifications.unreadCount() > 0) {
                <span class="count" aria-hidden="true">{{ unreadBadge() }}</span>
              }
            </a>
          }
          <label class="theme">
            Theme
            <select #select [value]="theme.choice()" (change)="theme.choose(select.value)">
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <div class="account" role="group" aria-label="Account">
            @if (session.user(); as user) {
              <a class="user" [routerLink]="['/users', user.username]">
                <app-avatar [name]="user.username" [src]="avatar()" />
                <span class="username">{{ user.username }}</span>
              </a>
              <button appButton type="button" (click)="signOut()">Sign out</button>
            } @else if (session.settled() || session.presumedGuest()) {
              <a appButton variant="quiet" routerLink="/auth/login" [queryParams]="returnQuery()"
                >Sign in</a
              >
              <a
                appButton
                variant="primary"
                routerLink="/auth/register"
                [queryParams]="returnQuery()"
                >Create account</a
              >
            }
          </div>
        </div>
      </div>
      @if (error(); as description) {
        <app-error-state class="error" [error]="description" (retry)="signOut()" />
      }
    </header>
  `,
  // 64rem: from here on, every entry and a long username fit into one row.
  styles: `
    header {
      border-block-end: 1px solid var(--color-border);
      background: var(--color-surface);
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-4);
      max-inline-size: var(--page-width);
      margin-inline: auto;
      padding: var(--space-2) var(--space-4);
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-block-size: var(--control-size);
      margin-inline-end: auto;
      color: var(--color-text);
      font-weight: var(--weight-bold);
      text-decoration: none;
    }
    .menu {
      display: none;
      flex-basis: 100%;
      min-inline-size: 0;
      flex-direction: column;
      gap: var(--space-4);
      padding-block: var(--space-2);
    }
    .menu.open {
      display: flex;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      padding: 0;
      list-style: none;
    }
    nav a {
      display: flex;
      align-items: center;
      min-block-size: var(--control-size);
      padding-inline: var(--space-3);
      border-radius: var(--radius-sm);
      color: var(--color-text);
      text-decoration: none;
    }
    nav a:hover {
      background: var(--color-hover);
    }
    nav a[aria-current],
    .inbox[aria-current] {
      background: var(--color-accent-soft);
      color: var(--color-link);
      font-weight: var(--weight-medium);
    }
    .inbox {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-block-size: var(--control-size);
      padding-inline: var(--space-3);
      border-radius: var(--radius-sm);
      color: var(--color-text);
      text-decoration: none;
    }
    .inbox:hover {
      background: var(--color-hover);
    }
    .count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-inline-size: 1.5rem;
      padding-inline: var(--space-2);
      border-radius: var(--radius-full);
      background: var(--color-accent);
      color: var(--color-on-accent);
      font-size: var(--text-sm);
      font-weight: var(--weight-bold);
      line-height: 1.4;
    }
    .theme {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      padding-inline: var(--space-3);
      color: var(--color-muted);
      font-size: var(--text-sm);
    }
    select {
      min-block-size: var(--control-size);
      padding-inline: var(--space-2);
      border: 1px solid var(--color-control);
      border-radius: var(--radius-sm);
      background: var(--color-surface);
      color: var(--color-text);
    }
    .account {
      display: flex;
      min-inline-size: 0;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
    .account > * {
      flex: 1 1 auto;
    }
    .user {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
      min-block-size: var(--control-size);
      padding-inline: var(--space-3);
      border-radius: var(--radius-sm);
      color: var(--color-text);
      text-decoration: none;
    }
    .user:hover {
      background: var(--color-hover);
    }
    .username {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .error {
      margin: var(--space-2) var(--space-4) var(--space-4);
    }
    @media (min-width: 64rem) {
      .toggle {
        display: none;
      }
      .brand {
        margin-inline-end: 0;
      }
      .menu,
      .menu.open {
        display: flex;
        flex: 1;
        flex-flow: row wrap;
        align-items: center;
        padding-block: 0;
      }
      nav {
        margin-inline-end: auto;
      }
      ul {
        flex-direction: row;
      }
      .theme,
      .user {
        padding-inline: 0;
      }
      .username {
        max-inline-size: 10rem;
      }
    }
  `,
})
export class Header {
  private readonly router = inject(Router);
  private readonly account = inject(Account);
  private readonly mediaUrls = inject(MediaUrls);
  private readonly toasts = inject(Toasts);
  private readonly webPush = inject(WebPushService);
  protected readonly session = inject(Session);
  protected readonly notifications = inject(NotificationsService);
  protected readonly theme = inject(Theme);

  protected readonly unreadBadge = computed(() =>
    formatUnreadCount(this.notifications.unreadCount()),
  );
  protected readonly inboxLabel = computed(() => {
    const count = this.notifications.unreadCount();
    if (count <= 0) {
      return 'Notifications';
    }
    return count === 1
      ? 'Notifications, 1 unread notification'
      : `Notifications, ${count} unread notifications`;
  });
  protected readonly menuLabel = computed(() => {
    const count = this.notifications.unreadCount();
    if (!this.session.user() || count <= 0) {
      return null;
    }
    return count === 1 ? 'Menu, 1 unread notification' : `Menu, ${count} unread notifications`;
  });

  private readonly toggle = viewChild.required<string, ElementRef<HTMLElement>>('toggle', {
    read: ElementRef,
  });
  protected readonly menuOpen = signal(false);
  protected readonly error = signal<ErrorDescription | null>(null);

  // A feature adds its entry here together with its first page.
  protected readonly entries = computed((): NavigationEntry[] => [
    { label: 'Home', path: '/' },
    { label: 'Communities', path: '/communities' },
    ...(this.account.moderates() ? [{ label: 'Moderation', path: '/moderation' }] : []),
    ...(this.account.isAdmin() ? [{ label: 'Administration', path: '/admin' }] : []),
  ]);

  protected readonly avatar = computed(() => {
    const avatar = this.account.profile()?.avatar;
    return avatar ? this.mediaUrls.of(avatar) : null;
  });

  private readonly url = currentUrl();
  protected readonly returnQuery = computed((): Params => {
    const url = this.url();
    if (url === '/') {
      return {};
    }
    // On the auth pages, the page to return to is already in the query.
    const returnUrl: unknown = url.startsWith('/auth/')
      ? this.router.parseUrl(url).queryParams[RETURN_URL]
      : url;
    return { [RETURN_URL]: returnUrl };
  });

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationEnd) {
        // The shell moves the focus to the new page.
        this.menuOpen.set(false);
      } else if (event instanceof NavigationSkipped) {
        // The link of the page that is already open.
        this.closeMenu();
      }
    });
  }

  /** Gives the focus back, which would be lost with the hidden entries. */
  protected closeMenu(): void {
    if (this.menuOpen()) {
      this.menuOpen.set(false);
      this.toggle().nativeElement.focus();
    }
  }

  protected async signOut(): Promise<void> {
    this.error.set(null);
    try {
      await this.webPush.releaseBrowser();
      await this.session.signOut();
      this.toasts.show('You are signed out.');
    } catch (error) {
      this.error.set(describeError(error));
    }
  }
}
