import { Component, computed, inject, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { accountEmailRequestVerification } from '../../core/api/generated/fn/auth/account-email-request-verification';
import { accountEmailVerify } from '../../core/api/generated/fn/auth/account-email-verify';
import { safeReturnUrl } from '../../core/auth/return-url';
import { AccountNotices } from '../../core/errors/account-notices';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';

@Component({
  selector: 'app-confirm-email',
  imports: [ErrorState, ReactiveFormsModule, RouterLink],
  template: `
    <main>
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
        <form (submit)="$event.preventDefault(); confirm()">
          <label for="code">Code from the email</label>
          <input
            id="code"
            autocomplete="one-time-code"
            autocapitalize="none"
            spellcheck="false"
            [formControl]="code"
          />
          @if (error(); as description) {
            <app-error-state [error]="description" [retryable]="false" />
          }
          <button type="submit" [disabled]="busy()">Confirm</button>
        </form>
        <p>No email, or the code has expired?</p>
        <button type="button" [disabled]="busy()" (click)="requestCode()">Send a new code</button>
      }
    </main>
  `,
})
export class ConfirmEmail {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly notices = inject(AccountNotices);

  /** From the query, for someone who registered on the way to a page. */
  readonly returnUrl = input<string>();
  protected readonly next = computed(() => this.router.parseUrl(safeReturnUrl(this.returnUrl())));

  protected readonly code = new FormControl('', { nonNullable: true });
  protected readonly busy = signal(false);
  protected readonly confirmed = signal(false);
  protected readonly status = signal<string | null>(null);
  protected readonly error = signal<ErrorDescription | null>(null);

  protected confirm(): Promise<void> {
    const token = this.code.value.trim();
    if (!token) {
      this.error.set({ message: 'Enter the code from the email.', canRetry: false });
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
