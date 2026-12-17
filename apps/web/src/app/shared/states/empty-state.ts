import { Component, input } from '@angular/core';

/** A list without entries. What the user can do instead goes inside. */
@Component({
  selector: 'app-empty-state',
  template: `
    <p>{{ message() }}</p>
    <ng-content />
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
      padding: var(--space-8) var(--space-4);
      text-align: center;
    }
    p {
      color: var(--color-muted);
    }
  `,
})
export class EmptyState {
  readonly message = input.required<string>();
}
