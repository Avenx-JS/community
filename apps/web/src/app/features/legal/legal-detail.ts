import { Component, input } from '@angular/core';

/** A detail of the operator, or a visible gap where it is missing. */
@Component({
  selector: 'app-legal-detail',
  template: `
    @if (value(); as text) {
      {{ text }}
    } @else {
      <mark>[Still open: {{ missing() }}]</mark>
    }
  `,
  styles: `
    mark {
      padding-inline: var(--space-1);
      border-radius: 4px;
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
    }
  `,
})
export class LegalDetail {
  readonly value = input.required<string | null>();
  /** What is missing. */
  readonly missing = input.required<string>();
}
