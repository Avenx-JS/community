import { Component, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, from, map, Observable, of, switchMap, tap } from 'rxjs';
import { Api } from '../../core/api/generated/api';
import { authUsernameAvailable } from '../../core/api/generated/fn/auth/auth-username-available';
import { NameAvailabilityResponse } from '../../core/api/generated/models';
import { RETURN_URL } from '../../core/auth/return-url';
import { Session } from '../../core/auth/session';
import { failureOf } from '../../core/errors/api-error';
import { TextField } from '../../shared/forms/text-field';
import { ErrorState } from '../../shared/states/error-state';
import { Button } from '../../shared/ui/button';
import { AuthForm, emailError, fieldErrors, PASSWORD_HINT, passwordError } from './auth-form';

// The rule of the API (auth/dto).
const USERNAME = /^[a-zA-Z0-9_]{3,50}$/;

@Component({
  selector: 'app-register',
  imports: [Button, ErrorState, RouterLink, TextField],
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
      @if (error(); as description) {
        <app-error-state [error]="description" [retryable]="false" />
      }
      <button appButton type="submit" variant="primary">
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
export class Register extends AuthForm {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly session = inject(Session);

  /** From the query. */
  readonly returnUrl = input<string>();

  protected readonly username = new FormControl('', { nonNullable: true });
  protected readonly email = new FormControl('', { nonNullable: true });
  protected readonly password = new FormControl('', { nonNullable: true });
  protected readonly availability = signal('');
  protected readonly passwordHint = PASSWORD_HINT;

  constructor() {
    super();
    this.username.valueChanges
      .pipe(
        // The old answer is not about the new name.
        tap(() => this.availability.set('')),
        // The API allows 30 checks a minute.
        debounceTime(500),
        switchMap((name) => this.checkUsername(name.trim())),
        takeUntilDestroyed(),
      )
      .subscribe((text) => this.availability.set(text));
  }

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

  private checkUsername(name: string): Observable<string> {
    if (!USERNAME.test(name)) {
      return of('');
    }
    return from(this.api.invoke(authUsernameAvailable, { username: name })).pipe(
      map((answer) => describeAvailability(name, answer)),
      // Only a convenience: registering checks again.
      catchError(() => of('')),
    );
  }
}

function describeAvailability(
  name: string,
  { available, reason }: NameAvailabilityResponse,
): string {
  if (available) {
    return `${name} is available.`;
  }
  return reason === 'taken' ? `${name} is already taken.` : `${name} cannot be used.`;
}
