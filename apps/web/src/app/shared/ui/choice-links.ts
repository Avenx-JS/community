import { Component, input } from '@angular/core';
import { Params, RouterLink } from '@angular/router';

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
  imports: [RouterLink],
  template: `
    <nav [attr.aria-label]="label()">
      <span class="label" aria-hidden="true">{{ label() }}</span>
      <ul>
        @for (choice of choices(); track choice.value) {
          <li>
            <a
              [routerLink]="[]"
              queryParamsHandling="merge"
              [queryParams]="paramsFor(choice.value)"
              [attr.aria-current]="choice.value === current() ? 'true' : null"
              >{{ choice.label }}</a
            >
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
      gap: var(--space-2);
    }
    .label {
      color: var(--color-muted);
      font-size: var(--text-sm);
    }
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
      padding: 0;
      list-style: none;
    }
    a {
      display: inline-flex;
      align-items: center;
      min-block-size: var(--control-size);
      padding-inline: var(--space-3);
      border-radius: var(--radius-full);
      color: var(--color-text);
      text-decoration: none;
    }
    a:hover {
      background: var(--color-hover);
    }
    a[aria-current] {
      background: var(--color-accent-soft);
      color: var(--color-link);
      font-weight: var(--weight-medium);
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
