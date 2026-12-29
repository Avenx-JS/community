import { Component, inject, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { authForgotPassword } from '../../core/api/generated/fn/auth/auth-forgot-password';
import { fieldErrors, SubmitForm } from '../../core/forms/submit-form';
import { TextField } from '../../shared/forms/text-field';
import { ErrorState } from '../../shared/states/error-state';
import { Button } from '../../shared/ui/button';
import { emailError } from './auth-form';

@Component({
  selector: 'app-forgot-password',
  imports: [Button, ErrorState, RouterLink, TextField],
  template: `
    <h1>Forgotten password</h1>
    <p>Enter the email address of your account. We send you a code to choose a new password.</p>
    <form class="stack" method="post" novalidate (submit)="$event.preventDefault(); request()">
      <app-text-field
        fieldId="email"
        label="Email address"
        type="email"
        autocomplete="email"
        [control]="email"
        [error]="errorOf('email')"
      />
      @if (error(); as description) {
        <app-error-state [error]="description" [retryable]="false" />
      }
      <button appButton type="submit" variant="primary">
        {{ busy() ? 'Sending…' : 'Send code' }}
      </button>
    </form>
    <div role="status">
      @if (sent()) {
        <p>If this address has an account, a code is on its way. Earlier codes no longer work.</p>
      }
    </div>
    <p><a routerLink="/auth/reset-password">Enter the code and choose a new password</a></p>
  `,
  host: { class: 'narrow-page stack' },
})
export class ForgotPassword extends SubmitForm {
  private readonly api = inject(Api);

  protected readonly email = new FormControl('', { nonNullable: true });
  protected readonly sent = signal(false);

  protected request(): Promise<void> {
    const email = this.email.value.trim();
    this.sent.set(false);
    return this.submit(fieldErrors({ email: emailError(email) }), async () => {
      await this.api.invoke(authForgotPassword, { body: { email } });
      this.sent.set(true);
    });
  }
}
