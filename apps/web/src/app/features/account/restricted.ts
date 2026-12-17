import { DatePipe } from '@angular/common';
import { Component, inject, signal, viewChild } from '@angular/core';
import { FormControl } from '@angular/forms';
import { Api } from '../../core/api/generated/api';
import { appealsCreate } from '../../core/api/generated/fn/appeals/appeals-create';
import { AccountNotices } from '../../core/errors/account-notices';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { TextField } from '../../shared/forms/text-field';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';
import { Button } from '../../shared/ui/button';

@Component({
  selector: 'app-restricted',
  imports: [Button, DatePipe, ErrorState, TextField],
  template: `
    <h1>Restricted account</h1>
    @if (notices.restriction(); as restriction) {
      <p>
        @if (restriction.type === 'ban') {
          A platform administrator banned your account.
        } @else if (restriction.expiresAt) {
          A platform administrator suspended your account until
          {{ restriction.expiresAt | date: 'medium' }}.
        } @else {
          A platform administrator suspended your account.
        }
      </p>
      <p>
        You can still read public content, your notifications and your messages with moderators, and
        change your password. Everything else is not available while the restriction lasts.
      </p>

      <h2>Appeal the decision</h2>
      <div role="status">
        @if (sent()) {
          <p>Your appeal was sent. You will get a notification when it is decided.</p>
        }
      </div>
      @if (restriction.id; as id) {
        @if (!sent()) {
          <p>
            Another administrator than the one who decided will review it. You can appeal a decision
            once.
          </p>
          <form class="stack" (submit)="$event.preventDefault(); send(id)">
            <app-text-field
              fieldId="reason"
              label="Why should the decision be reversed?"
              autocomplete="off"
              hint="Between 10 and 2,000 characters."
              [rows]="6"
              [control]="reason"
              [error]="reasonError()"
            />
            @if (error(); as description) {
              <app-error-state [error]="description" [retryable]="false" />
            }
            <button appButton type="submit" variant="primary" [disabled]="sending()">
              Send appeal
            </button>
          </form>
        }
      } @else {
        <p>Sign in again to write your appeal here.</p>
      }
    } @else {
      <p>No restriction of your account is known.</p>
    }
  `,
  host: { class: 'narrow-page stack' },
})
export class Restricted {
  private readonly api = inject(Api);
  protected readonly notices = inject(AccountNotices);

  protected readonly reason = new FormControl('', { nonNullable: true });
  protected readonly sending = signal(false);
  protected readonly sent = signal(false);
  protected readonly reasonError = signal<string | null>(null);
  private readonly field = viewChild(TextField);
  protected readonly error = signal<ErrorDescription | null>(null);

  protected async send(restrictionId: string): Promise<void> {
    if (this.sending()) {
      return;
    }
    this.error.set(null);
    // Trimmed, as the API counts it.
    const reason = this.reason.value.trim();
    const invalid = reason.length < 10 || reason.length > 2000;
    this.reasonError.set(invalid ? 'Write between 10 and 2,000 characters.' : null);
    if (invalid) {
      this.field()?.focus();
      return;
    }

    this.sending.set(true);
    try {
      await this.api.invoke(appealsCreate, {
        body: {
          target_type: 'restriction',
          target_id: restrictionId,
          reason,
        },
      });
      this.sent.set(true);
    } catch (error) {
      this.error.set(
        failureOf(error).kind === 'conflict'
          ? {
              message:
                'This decision can no longer be appealed: it was already appealed, ' +
                'is too old or is no longer in force.',
              canRetry: false,
            }
          : describeError(error),
      );
    } finally {
      this.sending.set(false);
    }
  }
}
