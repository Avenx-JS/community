import { Component, input } from '@angular/core';

/** A short label on content, such as "NSFW" or "Locked". */
@Component({
  selector: 'app-badge',
  template: '<ng-content />',
  host: { '[attr.data-tone]': 'tone()' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      padding: 0 var(--space-2);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-full);
      background: var(--color-surface);
      color: var(--color-muted);
      font-size: var(--text-sm);
      font-weight: var(--weight-medium);
      line-height: 1.6;
      white-space: nowrap;
    }
    :host([data-tone='danger']) {
      border-color: transparent;
      background: var(--color-danger-soft);
      color: var(--color-danger);
    }
    :host([data-tone='warning']) {
      border-color: transparent;
      background: var(--color-warning-soft);
      color: var(--color-warning);
    }
  `,
})
export class Badge {
  readonly tone = input<'neutral' | 'danger' | 'warning'>('neutral');
}
