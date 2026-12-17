import { Component, input } from '@angular/core';

/**
 * The look of a button, for `<button>` and for a link that stands out like one.
 * One `primary` per form or dialog. `danger` is for what cannot be undone.
 */
@Component({
  selector: 'button[appButton], a[appButton]',
  template: '<ng-content />',
  host: { '[attr.data-variant]': 'variant()' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2);
      min-block-size: var(--control-size);
      padding: var(--space-2) var(--space-4);
      border: 1px solid var(--color-control);
      border-radius: var(--radius-sm);
      background: var(--color-surface);
      color: var(--color-text);
      font-weight: var(--weight-medium);
      line-height: var(--leading-tight);
      text-align: center;
      text-decoration: none;
      cursor: pointer;
      transition: background-color 120ms;
    }
    :host(:hover) {
      background: var(--color-hover);
    }
    :host([data-variant='primary']) {
      border-color: transparent;
      background: var(--color-accent);
      color: var(--color-on-accent);
    }
    :host([data-variant='primary']:hover) {
      background: var(--color-accent-hover);
    }
    :host([data-variant='danger']) {
      border-color: transparent;
      background: var(--color-danger);
      color: var(--color-on-danger);
    }
    :host([data-variant='danger']:hover) {
      background: var(--color-danger-hover);
    }
    :host([data-variant='quiet']) {
      border-color: transparent;
      background: transparent;
    }
    :host([data-variant='quiet']:hover) {
      background: var(--color-hover);
    }
    :host(:disabled) {
      opacity: 0.55;
      cursor: not-allowed;
    }
  `,
})
export class Button {
  readonly variant = input<'primary' | 'secondary' | 'danger' | 'quiet'>('secondary');
}
