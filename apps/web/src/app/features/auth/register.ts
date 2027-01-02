import { Component, inject, input } from '@angular/core';
import { FormControl } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { authUsernameAvailable } from '../../core/api/generated/fn/auth/auth-username-available';
import { RETURN_URL } from '../../core/auth/return-url';
import { Session } from '../../core/auth/session';
import { failureOf } from '../../core/errors/api-error';
import { nameAvailability } from '../../core/forms/name-availability';
import { fieldErrors, SubmitForm } from '../../core/forms/submit-form';
import { TextField } from '../../shared/forms/text-field';
import { ErrorState } from '../../shared/states/error-state';
import { emailError, PASSWORD_HINT, passwordError } from './auth-form';

// The rule of the API (auth/dto).
const USERNAME = /^[a-zA-Z0-9_]{3,50}$/;

@Component({
  selector: 'app-register',
  imports: [MatButton, ErrorState, RouterLink, TextField],
  template: `
    <h1>Create an account</h1>
    <form class="stack" method="post" novalidate (submit)="$event.preventDefault(); register()">
      <app-text-field
        fieldId="username"
        label="Username"
        autocomplete="username"
        hint="3 to 50 letters, digits or underscores. Everyone can see it."
        [control]="username"
        [error]="errorOf('username')"
      />
      <p role="status">{{ availability() }}</p>
      <app-text-field
        fieldId="email"
        label="Email address"
        type="email"
        autocomplete="email"
        hint="We send a code to confirm it."
        [control]="email"
        [error]="errorOf('email')"
      />
      <app-text-field
        fieldId="new-password"
        label="Password"
        type="password"
        autocomplete="new-password"
        [hint]="passwordHint"
        [control]="password"
        [error]="errorOf('new-password')"
      />
      <p>
        Please read the <a routerLink="/terms">terms of use</a> first. The
        <a routerLink="/privacy">privacy policy</a> says what we store about you.
      </p>
      @if (error(); as description) {
        <app-error-state [error]="description" [retryable]="false" />
      }
      <button matButton="filled" type="submit">
        {{ busy() ? 'Creating account…' : 'Create account' }}
      </button>
    </form>
    <p>
      Already have an account?
      <a routerLink="/auth/login" queryParamsHandling="preserve">Sign in</a>
    </p>
  `,
  host: { class: 'narrow-page stack' },
})
export class Register extends SubmitForm {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly session = inject(Session);

  /** From the query. */
  readonly returnUrl = input<string>();

  protected readonly username = new FormControl('', { nonNullable: true });
  protected readonly email = new FormControl('', { nonNullable: true });
  protected readonly password = new FormControl('', { nonNullable: true });
  protected readonly availability = nameAvailability(this.username, USERNAME, (username) =>
    this.api.invoke(authUsernameAvailable, { username }),
  );
  protected readonly passwordHint = PASSWORD_HINT;

  protected register(): Promise<void> {
    const username = this.username.value.trim();
    const email = this.email.value.trim();
    const password = this.password.value;
    return this.submit(
      fieldErrors({
        username: !USERNAME.test(username) && 'Use 3 to 50 letters, digits or underscores.',
        email: emailError(email),
        'new-password': passwordError(password),
      }),
      async () => {
        await this.session.register(username, email, password);
        await this.router.navigate(['/account/confirm-email'], {
          queryParams: { [RETURN_URL]: this.returnUrl() },
          replaceUrl: true,
        });
      },
      (error) => {
        switch (failureOf(error).kind) {
          case 'conflict':
            // The API does not say which, so that nobody can look up addresses.
            return 'The account could not be created. The username or email address may already be in use.';
          case 'validation':
            return 'The account could not be created. Check the email address, or try another username.';
          default:
            return null;
        }
      },
    );
  }
}
