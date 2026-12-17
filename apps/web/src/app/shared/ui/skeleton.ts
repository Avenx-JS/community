import { Component, computed, input } from '@angular/core';

/**
 * Grey lines in the place of text that is loading. Screen readers skip them, so
 * put them inside `<app-loading-state>`, which announces the loading.
 */
@Component({
  selector: 'app-skeleton',
  template: `
    @for (line of rows(); track line) {
      <span></span>
    }
  `,
  host: { 'aria-hidden': 'true' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-3);
    }
    span {
      block-size: 1rem;
      border-radius: var(--radius-sm);
      background: var(--color-border);
      animation: pulse 1.6s ease-in-out infinite alternate;
    }
    span:last-child:not(:only-child) {
      inline-size: 60%;
    }
    @keyframes pulse {
      to {
        opacity: 0.45;
      }
    }
  `,
})
export class Skeleton {
  readonly lines = input(3);
  protected readonly rows = computed(() => Array.from({ length: this.lines() }, (_, i) => i));
}
