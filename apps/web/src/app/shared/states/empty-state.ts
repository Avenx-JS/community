import { Component, input } from '@angular/core';

/** A list without entries. What the user can do instead goes inside. */
@Component({
  selector: 'app-empty-state',
  template: `
    <p>{{ message() }}</p>
    <ng-content />
  `,
})
export class EmptyState {
  readonly message = input.required<string>();
}
