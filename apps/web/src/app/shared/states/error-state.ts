import { Component, input, output } from '@angular/core';
import { Button } from '../ui/button';

/** Made by `describeError` in core/errors. */
export interface ErrorDescription {
  message: string;
  canRetry: boolean;
}

/**
 * A failed load or action. Put it behind an `@if`: the alert role makes screen
 * readers announce it when it appears. Listen to `retry` only to repeat a read
 * or something the user explicitly sent.
 */
@Component({
  selector: 'app-error-state',
  imports: [Button],
  template: `
    <div role="alert">
      <p>{{ error().message }}</p>
    </div>
    @if (error().canRetry && retryable()) {
      <button appButton type="button" (click)="retry.emit()">Try again</button>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      padding: var(--space-3) var(--space-4);
      border: 1px solid var(--color-danger);
      border-radius: var(--radius-sm);
      background: var(--color-danger-soft);
      color: var(--color-danger);
    }
  `,
})
export class ErrorState {
  readonly error = input.required<ErrorDescription>();
  /** Set to false where a form already has a submit button. */
  readonly retryable = input(true);
  readonly retry = output();
}
