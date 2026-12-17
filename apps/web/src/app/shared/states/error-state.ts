import { Component, input, output } from '@angular/core';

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
  template: `
    <div role="alert">
      <p>{{ error().message }}</p>
    </div>
    @if (error().canRetry && retryable()) {
      <button type="button" (click)="retry.emit()">Try again</button>
    }
  `,
})
export class ErrorState {
  readonly error = input.required<ErrorDescription>();
  /** Set to false where a form already has a submit button. */
  readonly retryable = input(true);
  readonly retry = output();
}
