import { Component, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { Icon } from '../ui/icon';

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
  imports: [Icon, MatButton],
  template: `
    <app-icon name="error" />
    <div role="alert">
      <p>{{ error().message }}</p>
    </div>
    @if (error().canRetry && retryable()) {
      <button matButton type="button" (click)="retry.emit()">Try again</button>
    }
  `,
  styles: `
    :host {
      --mat-button-text-label-text-color: currentcolor;
      --mat-button-text-state-layer-color: currentcolor;
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-3) var(--space-4);
      border-radius: 12px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    div {
      flex: 1;
      min-inline-size: 0;
    }
    button {
      flex: none;
    }
  `,
})
export class ErrorState {
  readonly error = input.required<ErrorDescription>();
  /** Set to false where a form already has a submit button. */
  readonly retryable = input(true);
  readonly retry = output();
}
