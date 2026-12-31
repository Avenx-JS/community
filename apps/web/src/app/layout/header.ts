import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDivider } from '@angular/material/divider';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatToolbar } from '@angular/material/toolbar';
import { Params, Router, RouterLink } from '@angular/router';
import { MediaUrls } from '../core/api/media-urls';
import { Account } from '../core/auth/account';
import { RETURN_URL } from '../core/auth/return-url';
import { Session } from '../core/auth/session';
import { describeError } from '../core/errors/describe-error';
import { WebPushService } from '../core/notifications/web-push.service';
import { Toasts } from '../core/toasts/toasts';
import { ErrorDescription, ErrorState } from '../shared/states/error-state';
import { Avatar } from '../shared/ui/avatar';
import { Icon, IconName } from '../shared/ui/icon';
import { currentUrl } from './current-url';
import { Theme, ThemeChoice } from './theme';

const THEMES: readonly { value: ThemeChoice; label: string; icon: IconName }[] = [
  { value: 'system', label: 'System', icon: 'contrast' },
  { value: 'light', label: 'Light', icon: 'light_mode' },
  { value: 'dark', label: 'Dark', icon: 'dark_mode' },
];

/** The top bar: the name of the platform, the theme and the account. */
@Component({
  selector: 'app-header',
  imports: [
    Avatar,
    ErrorState,
    Icon,
    MatButton,
    MatDivider,
    MatIconButton,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatToolbar,
    ReactiveFormsModule,
    RouterLink,
  ],
  template: `
    <header>
      <mat-toolbar>
        <a class="brand" routerLink="/">
          <img src="favicon.svg" alt="" width="32" height="32" />
          <span>Avenx.js <span class="long">Community</span></span>
        </a>
        <form
          class="header-search"
          role="search"
          method="get"
          action="/search"
          (submit)="$event.preventDefault(); search()"
        >
          <input
            type="search"
            name="q"
            aria-label="Search"
            placeholder="Search…"
            autocomplete="off"
            [attr.maxlength]="100"
            [formControl]="searchTerm"
          />
          <button matIconButton type="submit" aria-label="Submit search">
            <app-icon name="search" />
          </button>
        </form>
        <span class="spacer"></span>
        <a matIconButton class="search-link" routerLink="/search" aria-label="Search">
          <app-icon name="search" />
        </a>
        <button matIconButton type="button" aria-label="Theme" [matMenuTriggerFor]="themes">
          <app-icon [name]="themeIcon()" />
        </button>
        <mat-menu #themes="matMenu" xPosition="before">
          @for (choice of choices; track choice.value) {
            <button
              mat-menu-item
              type="button"
              role="menuitemradio"
              [attr.aria-checked]="choice.value === theme.choice()"
              (click)="theme.choose(choice.value)"
            >
              <app-icon matMenuItemIcon [name]="choice.icon" />
              {{ choice.label }}
              @if (choice.value === theme.choice()) {
                <app-icon class="chosen" name="check" />
              }
            </button>
          }
        </mat-menu>
        <div class="account" role="group" aria-label="Account">
          @if (session.user(); as user) {
            <button
              matIconButton
              type="button"
              [attr.aria-label]="'Account of ' + user.username"
              [matMenuTriggerFor]="menu"
            >
              <app-avatar [name]="user.username" [src]="avatar()" />
            </button>
            <mat-menu #menu="matMenu" xPosition="before">
              <a mat-menu-item [routerLink]="['/users', user.username]">
                <app-icon matMenuItemIcon name="person" />
                {{ user.username }}
              </a>
              <mat-divider />
              <button mat-menu-item type="button" (click)="signOut()">
                <app-icon matMenuItemIcon name="logout" />
                Sign out
              </button>
            </mat-menu>
          } @else if (session.settled() || session.presumedGuest()) {
            <a matButton routerLink="/auth/login" [queryParams]="returnQuery()">Sign in</a>
            <a
              matButton="filled"
              class="register"
              routerLink="/auth/register"
              [queryParams]="returnQuery()"
              >Create account</a
            >
          }
        </div>
      </mat-toolbar>
      @if (error(); as description) {
        <app-error-state class="error" [error]="description" (retry)="signOut()" />
      }
    </header>
  `,
  styles: `
    :host {
      position: sticky;
      inset-block-start: 0;
      z-index: 6;
      display: block;
      border-block-end: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
    }
    mat-toolbar {
      gap: var(--space-1);
      block-size: var(--header-size);
      padding-inline: var(--space-3);
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-block-size: 3rem;
      padding-inline: var(--space-1);
      border-radius: 12px;
      color: var(--mat-sys-on-surface);
      font-size: 1.125rem;
      font-weight: 750;
      letter-spacing: -0.02em;
      text-decoration: none;
    }
    .spacer {
      flex: 1;
    }
    .header-search {
      display: none;
      align-items: center;
      flex: 0 1 22rem;
      min-inline-size: 0;
      margin-inline-start: var(--space-4);
      padding-inline-start: var(--space-3);
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 999px;
      background: var(--mat-sys-surface-container-low);
    }
    .header-search:focus-within {
      border-color: var(--mat-sys-primary);
    }
    .header-search input {
      flex: 1;
      min-inline-size: 0;
      border: 0;
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 0.9375rem;
      outline: none;
    }
    .search-link {
      display: inline-flex;
    }
    .account {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
    .account app-avatar {
      margin: -0.375rem;
    }
    .chosen {
      margin-inline-start: var(--space-3);
      color: var(--mat-sys-primary);
      vertical-align: middle;
    }
    .error {
      margin: 0 var(--space-4) var(--space-4);
    }
    @media (max-width: 40rem) {
      .register {
        display: none;
      }
    }
    @media (max-width: 26rem) {
      .long {
        display: none;
      }
    }
    @media (min-width: 48rem) {
      .header-search {
        display: flex;
      }
      .search-link {
        display: none;
      }
    }
    @media (min-width: 64rem) {
      mat-toolbar {
        padding-inline: var(--space-6);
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
  protected readonly theme = inject(Theme);
  protected readonly choices = THEMES;
  protected readonly searchTerm = new FormControl('', { nonNullable: true });

  protected readonly error = signal<ErrorDescription | null>(null);

  protected readonly themeIcon = computed(
    () => THEMES.find(({ value }) => value === this.theme.choice())?.icon ?? 'contrast',
  );
  protected readonly avatar = computed(() => {
    const avatar = this.account.profile()?.avatar;
    return avatar ? this.mediaUrls.of(avatar) : null;
  });

  private readonly url = currentUrl();

  constructor() {
    effect(() => {
      const url = this.url();
      untracked(() => {
        if (url === '/search' || url.startsWith('/search?') || url.startsWith('/search#')) {
          const queryParam: unknown = this.router.parseUrl(url).queryParams['q'];
          const next = typeof queryParam === 'string' ? queryParam : '';
          if (this.searchTerm.value !== next) {
            this.searchTerm.setValue(next);
          }
        }
      });
    });
  }

  protected search(): void {
    const q = this.searchTerm.value.trim();
    void this.router.navigate(['/search'], { queryParams: q ? { q } : {} });
  }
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
