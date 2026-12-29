import { Component, inject, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { authResetPassword } from '../../core/api/generated/fn/auth/auth-reset-password';
import { Session } from '../../core/auth/session';
import { failureOf } from '../../core/errors/api-error';
import { fieldErrors, SubmitForm } from '../../core/forms/submit-form';
import { TextField } from '../../shared/forms/text-field';
import { ErrorState } from '../../shared/states/error-state';
import { Button } from '../../shared/ui/button';
import { PASSWORD_HINT, passwordError } from './auth-form';

@Component({
  selector: 'app-reset-password',
  imports: [Button, ErrorState, RouterLink, TextField],
  template: `
    <h1>Choose a new password</h1>
    <div role="status">
      @if (done()) {
        <p>Your password is changed. You are signed out on all devices.</p>
      }
    </div>
    @if (done()) {
      <p><a routerLink="/auth/login">Sign in with the new password</a></p>
    } @else {
      <form class="stack" method="post" novalidate (submit)="$event.preventDefault(); reset()">
        <app-text-field
          fieldId="code"
          label="Code from the email"
          autocomplete="one-time-code"
          [control]="code"
          [error]="errorOf('code')"
        />
        <app-text-field
          fieldId="new-password"
          label="New password"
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
          {{ busy() ? 'Saving…' : 'Save password' }}
        </button>
      </form>
      <p><a routerLink="/auth/forgot-password">Send a new code</a></p>
    }
  `,
  host: { class: 'narrow-page stack' },
})
export class ResetPassword extends SubmitForm {
  private readonly api = inject(Api);
  private readonly session = inject(Session);

  protected readonly code = new FormControl('', { nonNullable: true });
  protected readonly password = new FormControl('', { nonNullable: true });
  protected readonly done = signal(false);
  protected readonly passwordHint = PASSWORD_HINT;

  protected reset(): Promise<void> {
    const token = this.code.value.trim();
    const password = this.password.value;
    return this.submit(
      fieldErrors({
        code: !token && 'Enter the code from the email.',
        'new-password': passwordError(password),
      }),
      async () => {
        await this.api.invoke(authResetPassword, { body: { token, new_password: password } });
        // The API has ended every session and removed the cookie.
        this.session.end();
        this.done.set(true);
      },
      (error) =>
        failureOf(error).kind === 'validation'
          ? 'This code is not valid or has expired. Check it, or send a new one.'
          : null,
    );
  }
}
