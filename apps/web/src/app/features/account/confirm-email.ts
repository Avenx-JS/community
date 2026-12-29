import { Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormControl } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { accountEmailRequestVerification } from '../../core/api/generated/fn/auth/account-email-request-verification';
import { accountEmailVerify } from '../../core/api/generated/fn/auth/account-email-verify';
import { safeReturnUrl } from '../../core/auth/return-url';
import { AccountNotices } from '../../core/errors/account-notices';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { TextField } from '../../shared/forms/text-field';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';

@Component({
  selector: 'app-confirm-email',
  imports: [MatButton, ErrorState, RouterLink, TextField],
  template: `
    <h1>Confirm your email address</h1>
    <div role="status">
      @if (status(); as text) {
        <p>{{ text }}</p>
      }
    </div>
    @if (confirmed()) {
      <p><a [routerLink]="next()">Continue</a></p>
    } @else {
      <p>Posting, commenting and uploading need a confirmed address. We sent you a code.</p>
      <form class="stack" (submit)="$event.preventDefault(); confirm()">
        <app-text-field
          fieldId="code"
          label="Code from the email"
          autocomplete="one-time-code"
          [control]="code"
          [error]="codeError()"
        />
        @if (error(); as description) {
          <app-error-state [error]="description" [retryable]="false" />
        }
        <button matButton="filled" type="submit" [disabled]="busy()">Confirm</button>
      </form>
      <p>No email, or the code has expired?</p>
      <button matButton="outlined" type="button" [disabled]="busy()" (click)="requestCode()">
        Send a new code
      </button>
    }
  `,
  host: { class: 'narrow-page stack' },
})
export class ConfirmEmail {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly notices = inject(AccountNotices);

  /** From the query, for someone who registered on the way to a page. */
  readonly returnUrl = input<string>();
  protected readonly next = computed(() => this.router.parseUrl(safeReturnUrl(this.returnUrl())));

  protected readonly code = new FormControl('', { nonNullable: true });
  protected readonly codeError = signal<string | null>(null);
  private readonly field = viewChild(TextField);
  protected readonly busy = signal(false);
  protected readonly confirmed = signal(false);
  protected readonly status = signal<string | null>(null);
  protected readonly error = signal<ErrorDescription | null>(null);

  protected confirm(): Promise<void> {
    const token = this.code.value.trim();
    if (!token) {
      this.error.set(null);
      this.codeError.set('Enter the code from the email.');
      this.field()?.focus();
      return Promise.resolve();
    }
    return this.run(
      async () => {
        await this.api.invoke(accountEmailVerify, { body: { token } });
        this.finish('Your email address is confirmed.');
      },
      'validation',
      () =>
        this.error.set({
          message: 'This code is not valid or has expired. Check it, or send a new one.',
          canRetry: false,
        }),
    );
  }

  protected requestCode(): Promise<void> {
    return this.run(
      async () => {
        await this.api.invoke(accountEmailRequestVerification);
        this.status.set('A new code is on its way. Earlier codes no longer work.');
      },
      'conflict',
      () => this.finish('Your email address is already confirmed.'),
    );
  }

  private finish(text: string): void {
    this.confirmed.set(true);
    this.status.set(text);
    this.notices.emailConfirmed();
  }

  // One request at a time; `expected` is the failure the action explains itself.
  private async run(
    action: () => Promise<void>,
    expected: 'validation' | 'conflict',
    onExpected: () => void,
  ): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.status.set(null);
    this.error.set(null);
    this.codeError.set(null);
    try {
      await action();
    } catch (error) {
      if (failureOf(error).kind === expected) {
        onExpected();
      } else {
        this.error.set(describeError(error));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
