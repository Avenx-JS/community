import { Component, input } from '@angular/core';

/** Something is loading. An `<app-skeleton>` inside shows what will be there. */
@Component({
  selector: 'app-loading-state',
  template: `
    <p role="status">{{ label() }}</p>
    <ng-content />
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
    }
    p {
      color: var(--color-muted);
    }
  `,
})
export class LoadingState {
  readonly label = input('Loading…');
}
