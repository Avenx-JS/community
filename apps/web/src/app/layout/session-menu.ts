import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Params, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { RETURN_URL } from '../core/auth/return-url';
import { Session } from '../core/auth/session';
import { describeError } from '../core/errors/describe-error';
import { ErrorDescription, ErrorState } from '../shared/states/error-state';

/** Signing in and out, until the shell has a header. */
@Component({
  selector: 'app-session-menu',
  imports: [ErrorState, RouterLink],
  template: `
    <nav aria-label="Account">
      @if (session.user(); as user) {
        <span>Signed in as {{ user.username }}</span>
        <button type="button" (click)="signOut()">Sign out</button>
        @if (error(); as description) {
          <app-error-state [error]="description" (retry)="signOut()" />
        }
      } @else if (session.settled()) {
        <a routerLink="/auth/login" [queryParams]="returnQuery()">Sign in</a>
        <a routerLink="/auth/register" [queryParams]="returnQuery()">Create account</a>
      }
    </nav>
  `,
})
export class SessionMenu {
  private readonly router = inject(Router);
  protected readonly session = inject(Session);
  protected readonly error = signal<ErrorDescription | null>(null);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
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
      await this.session.signOut();
    } catch (error) {
      this.error.set(describeError(error));
    }
  }
}
