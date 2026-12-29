import { Component, effect, inject, input, untracked } from '@angular/core';
import { FormControl } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { urlAfterSignIn } from '../../core/auth/guards';
import { Session } from '../../core/auth/session';
import { AccountNotices } from '../../core/errors/account-notices';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { fieldErrors, SubmitForm } from '../../core/forms/submit-form';
import { TextField } from '../../shared/forms/text-field';
import { ErrorState } from '../../shared/states/error-state';
import { Button } from '../../shared/ui/button';

@Component({
  selector: 'app-login',
  imports: [Button, ErrorState, RouterLink, TextField],
  // method="post", here and in the other forms: if one is ever sent without
  // JavaScript, the password must not end up in the URL.
  template: `
    <h1>Sign in</h1>
    @if (session.restoreError(); as failure) {
      <app-error-state [error]="describe(failure)" (retry)="session.restored()" />
    }
    <form class="stack" method="post" novalidate (submit)="$event.preventDefault(); signIn()">
      <app-text-field
        fieldId="username"
        label="Username or email address"
        autocomplete="username"
        [control]="identifier"
        [error]="errorOf('username')"
      />
      <app-text-field
        fieldId="password"
        label="Password"
        type="password"
        autocomplete="current-password"
        [control]="password"
        [error]="errorOf('password')"
      />
      @if (error(); as description) {
        <app-error-state [error]="description" [retryable]="false" />
      }
      <button appButton type="submit" variant="primary">
        {{ busy() ? 'Signing in…' : 'Sign in' }}
      </button>
    </form>
    <p><a routerLink="/auth/forgot-password">Forgotten your password?</a></p>
    <p>
      No account yet?
      <a routerLink="/auth/register" queryParamsHandling="preserve">Create one</a>
    </p>
  `,
  host: { class: 'narrow-page stack' },
})
export class Login extends SubmitForm {
  private readonly router = inject(Router);
  private readonly notices = inject(AccountNotices);
  protected readonly session = inject(Session);
  protected readonly describe = describeError;

  /** From the query. */
  readonly returnUrl = input<string>();

  protected readonly identifier = new FormControl('', { nonNullable: true });
  protected readonly password = new FormControl('', { nonNullable: true });

  constructor() {
    super();
    // Also when another tab has signed in.
    effect(() => {
      if (this.session.user()) {
        untracked(() => {
          const url = urlAfterSignIn(this.notices, this.returnUrl() ?? null);
          void this.router.navigateByUrl(url, { replaceUrl: true });
        });
      }
    });
  }

  protected signIn(): Promise<void> {
    const identifier = this.identifier.value.trim();
    const password = this.password.value;
    return this.submit(
      fieldErrors({
        username: !identifier && 'Enter your username or email address.',
        password: !password && 'Enter your password.',
      }),
      () => this.session.signIn(identifier, password),
      // 400: no account can have such a name or password.
      (error) =>
        ['unauthenticated', 'validation'].includes(failureOf(error).kind)
          ? 'The username, email address or password is not correct.'
          : null,
    );
  }
}
