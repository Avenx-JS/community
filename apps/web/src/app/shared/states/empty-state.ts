import { Component, input } from '@angular/core';
import { Icon, IconName } from '../ui/icon';

/** A list without entries. What the user can do instead goes inside. */
@Component({
  selector: 'app-empty-state',
  imports: [Icon],
  template: `
    <app-icon [name]="icon()" />
    <p>{{ message() }}</p>
    <ng-content />
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
      padding: var(--space-12) var(--space-4);
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: 20px;
      text-align: center;
    }
    app-icon {
      padding: var(--space-4);
      border-radius: 50%;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font-size: 1.5rem;
    }
    p {
      max-inline-size: 28rem;
      margin-inline: auto;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class EmptyState {
  readonly message = input.required<string>();
  readonly icon = input<IconName>('forum');
}
