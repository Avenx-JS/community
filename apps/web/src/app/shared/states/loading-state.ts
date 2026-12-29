import { Component, input } from '@angular/core';
import { MatProgressBar } from '@angular/material/progress-bar';

/** Something is loading. An `<app-skeleton>` inside shows what will be there. */
@Component({
  selector: 'app-loading-state',
  imports: [MatProgressBar],
  template: `
    <mat-progress-bar mode="indeterminate" aria-hidden="true" />
    <p role="status">{{ label() }}</p>
    <ng-content />
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
    }
    mat-progress-bar {
      overflow: hidden;
      border-radius: 999px;
    }
    p {
      font-size: 0.875rem;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class LoadingState {
  readonly label = input('Loading…');
}
