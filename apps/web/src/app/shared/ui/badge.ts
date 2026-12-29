import { Component, input } from '@angular/core';

/** A short label, such as "Pinned". The words carry the meaning, not the colour. */
@Component({
  selector: 'app-badge',
  template: '<ng-content />',
  host: { '[attr.data-tone]': 'tone()' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      padding: 0.125rem 0.625rem;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.8125rem;
      font-weight: 600;
      line-height: 1.5;
      white-space: nowrap;
    }
    :host([data-tone='danger']) {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    :host([data-tone='warning']) {
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
    }
    :host([data-tone='accent']) {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
  `,
})
export class Badge {
  readonly tone = input<'neutral' | 'accent' | 'danger' | 'warning'>('neutral');
}
