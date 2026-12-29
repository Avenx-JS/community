import { Component, input } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { Params, RouterLink } from '@angular/router';
import { Icon } from './icon';

export interface Choice {
  readonly label: string;
  readonly value: string;
}

/** The choice in a query parameter. Anything unknown counts as the default. */
export function pick<T extends readonly Choice[]>(
  choices: T,
  value: string | undefined,
  fallback: T[number]['value'],
): T[number]['value'] {
  return choices.find((choice) => choice.value === value)?.value ?? fallback;
}

/**
 * A row of links that each set one query parameter of the current page, such
 * as the order of a list. Links rather than buttons: the choice is in the URL,
 * so reloading, sharing and "Back" keep it.
 */
@Component({
  selector: 'app-choice-links',
  imports: [Icon, MatButton, RouterLink],
  template: `
    <nav [attr.aria-label]="label()">
      <span class="label" aria-hidden="true">{{ label() }}</span>
      <ul>
        @for (choice of choices(); track choice.value) {
          @let chosen = choice.value === current();
          <li>
            <a
              [matButton]="chosen ? 'tonal' : 'text'"
              [routerLink]="[]"
              queryParamsHandling="merge"
              [queryParams]="paramsFor(choice.value)"
              [attr.aria-current]="chosen ? 'true' : null"
            >
              @if (chosen) {
                <app-icon matButtonIcon name="check" />
              }
              <span>{{ choice.label }}</span>
            </a>
          </li>
        }
      </ul>
    </nav>
  `,
  styles: `
    :host {
      display: block;
    }
    nav {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-2);
    }
    .label {
      min-inline-size: 2.5rem;
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
      padding: 0;
      list-style: none;
    }
    a:not([aria-current]) {
      --mat-button-text-label-text-color: var(--mat-sys-on-surface-variant);
    }
    a {
      --mat-button-tonal-horizontal-padding: 16px;
    }
  `,
})
export class ChoiceLinks {
  readonly label = input.required<string>();
  readonly param = input.required<string>();
  readonly choices = input.required<readonly Choice[]>();
  readonly current = input.required<string>();
  /** Left out of the URL, so that the plain address shows it. */
  readonly defaultValue = input<string>();
  /** Further parameters to set, such as `page: null` to start at the first page. */
  readonly reset = input<Params>({});

  protected paramsFor(value: string): Params {
    return { ...this.reset(), [this.param()]: value === this.defaultValue() ? null : value };
  }
}
