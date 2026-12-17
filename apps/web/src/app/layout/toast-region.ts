import { Component, inject } from '@angular/core';
import { Toasts } from '../core/toasts/toasts';
import { Button } from '../shared/ui/button';

@Component({
  selector: 'app-toast-region',
  imports: [Button],
  // The live region stays in the page, so that a new toast is announced.
  template: `
    <div
      role="status"
      (mouseenter)="toasts.hold()"
      (mouseleave)="toasts.release()"
      (focusin)="toasts.hold()"
      (focusout)="toasts.release()"
    >
      @for (toast of toasts.toasts(); track toast.id) {
        <div class="toast">
          <p>{{ toast.message }}</p>
          <button appButton type="button" variant="quiet" (click)="toasts.dismiss(toast.id)">
            Dismiss
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    [role='status'] {
      position: fixed;
      inset-block-end: var(--space-4);
      inset-inline: var(--space-4);
      z-index: 1;
      display: grid;
      gap: var(--space-2);
      max-inline-size: 26rem;
      margin-inline-start: auto;
    }
    .toast {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-md);
      background: var(--color-surface);
      box-shadow: var(--shadow-raised);
    }
    p {
      min-inline-size: 0;
    }
  `,
})
export class ToastRegion {
  protected readonly toasts = inject(Toasts);
}
