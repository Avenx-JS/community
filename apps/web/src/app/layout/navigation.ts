import { Component, computed, inject } from '@angular/core';
import { MatBadge } from '@angular/material/badge';
import { MatRipple } from '@angular/material/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { Account } from '../core/auth/account';
import { Session } from '../core/auth/session';
import { formatUnreadCount } from '../core/notifications/notification-presentation';
import { NotificationsService } from '../core/notifications/notifications.service';
import { Icon, IconName } from '../shared/ui/icon';

interface NavigationEntry {
  label: string;
  path: string;
  icon: IconName;
}

/**
 * The main navigation: a bar at the bottom of a phone, a rail beside the page
 * on a tablet and a list on a wide screen. Angular Material has none of the
 * first two. All of them are the same links, so it works without JavaScript and
 * is right in the page from the server, whatever the width.
 */
@Component({
  selector: 'app-navigation',
  imports: [Icon, MatBadge, MatRipple, RouterLink, RouterLinkActive],
  template: `
    <nav aria-label="Main">
      <ul>
        @for (entry of entries(); track entry.path) {
          <li>
            <a
              matRipple
              routerLinkActive
              #active="routerLinkActive"
              ariaCurrentWhenActive="page"
              [routerLink]="entry.path"
              [routerLinkActiveOptions]="{ exact: entry.path === '/' }"
            >
              <app-icon [name]="entry.icon" [filled]="active.isActive" />
              <span class="label">{{ entry.label }}</span>
            </a>
          </li>
        }
        @if (session.user()) {
          <li>
            <a
              class="inbox"
              matRipple
              routerLink="/notifications"
              routerLinkActive
              #active="routerLinkActive"
              ariaCurrentWhenActive="page"
              [attr.aria-label]="inboxLabel()"
            >
              <span
                class="badged"
                [matBadge]="unreadBadge()"
                [matBadgeHidden]="notifications.unreadCount() <= 0"
              >
                <app-icon name="notifications" [filled]="active.isActive" />
              </span>
              <span class="label">Notifications</span>
            </a>
          </li>
        }
      </ul>
    </nav>
  `,
  styles: `
    :host {
      position: fixed;
      inset-block-end: 0;
      inset-inline: 0;
      z-index: 5;
      padding-block-end: env(safe-area-inset-bottom);
      border-block-start: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
    }
    ul {
      display: flex;
      justify-content: space-around;
      min-block-size: var(--navigation-size);
      padding: var(--space-1);
      list-style: none;
    }
    li {
      display: flex;
      flex: 1 1 0;
      min-inline-size: 0;
      justify-content: center;
    }
    a {
      position: relative;
      display: flex;
      overflow: hidden;
      flex: 1;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-1);
      min-inline-size: 0;
      min-block-size: 3.5rem;
      max-inline-size: 8rem;
      border-radius: 16px;
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.75rem;
      font-weight: 600;
      line-height: 1.3;
      text-decoration: none;
    }
    a:hover {
      color: var(--mat-sys-on-surface);
    }
    app-icon {
      font-size: 1.2rem;
      padding: 0.125rem 1rem;
      border-radius: 999px;
    }
    a[aria-current] {
      color: var(--mat-sys-on-surface);
    }
    a[aria-current] app-icon {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .label {
      overflow: hidden;
      max-inline-size: 100%;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .badged {
      --mat-badge-container-overlap-offset: -20px;
      display: inline-flex;
    }
    @media (min-width: 40rem) {
      :host {
        position: sticky;
        inset-block: var(--header-size) auto;
        align-self: start;
        padding: 0;
        border: 0;
        background: none;
      }
      ul {
        flex-direction: column;
        justify-content: start;
        gap: var(--space-2);
        inline-size: 6.5rem;
        padding: var(--space-4) var(--space-2);
      }
      li {
        flex: none;
      }
    }
    @media (min-width: 64rem) {
      ul {
        inline-size: 15rem;
        gap: var(--space-1);
        padding: var(--space-6) var(--space-3);
      }
      a {
        flex-direction: row;
        justify-content: start;
        gap: var(--space-3);
        min-block-size: 3.25rem;
        max-inline-size: none;
        padding-inline: var(--space-4);
        border-radius: 999px;
        font-size: 0.9375rem;
      }
      a:hover {
        background: var(--mat-sys-surface-container);
      }
      a[aria-current] {
        background: var(--mat-sys-primary-container);
        color: var(--mat-sys-on-primary-container);
      }
      app-icon {
        padding: 0;
      }
      .badged {
        --mat-badge-container-overlap-offset: -8px;
      }
    }
  `,
})
export class Navigation {
  private readonly account = inject(Account);
  protected readonly session = inject(Session);
  protected readonly notifications = inject(NotificationsService);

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

  // A feature adds its entry here together with its first page.
  protected readonly entries = computed((): NavigationEntry[] => [
    { label: 'Home', path: '/', icon: 'home' },
    { label: 'Communities', path: '/communities', icon: 'groups' },
    ...(this.session.user()
      ? [{ label: 'Create post', path: '/create-post', icon: 'add' as const }]
      : []),
    ...(this.account.moderates()
      ? [{ label: 'Moderation', path: '/moderation', icon: 'shield_person' as const }]
      : []),
    ...(this.account.isAdmin()
      ? [{ label: 'Admin', path: '/admin', icon: 'admin_panel_settings' as const }]
      : []),
  ]);
}
