import { Component, computed, input } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { Icon } from './icon';

/** The number in the `page` query parameter. Anything the API would refuse counts as 1. */
export function readPage(value: string | undefined): number {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1;
}

/** Links to the previous and next page, kept in the `page` query parameter. */
@Component({
  selector: 'app-pager',
  imports: [Icon, MatButton, RouterLink],
  template: `
    @if (pages() > 1 || page() > 1) {
      <nav aria-label="Pages">
        @if (page() > 1) {
          <a
            matButton="outlined"
            class="previous"
            [routerLink]="[]"
            queryParamsHandling="merge"
            [queryParams]="{ page: page() === 2 ? null : page() - 1 }"
          >
            <app-icon matButtonIcon name="chevron_left" />
            Previous page
          </a>
        }
        <span class="where">Page {{ page() }} of {{ pages() }}</span>
        @if (page() < pages()) {
          <a
            matButton="outlined"
            class="next"
            [routerLink]="[]"
            queryParamsHandling="merge"
            [queryParams]="{ page: page() + 1 }"
          >
            Next page
            <app-icon matButtonIcon iconPositionEnd name="chevron_right" />
          </a>
        }
      </nav>
    }
  `,
  styles: `
    nav {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: var(--space-2);
      padding-block: var(--space-2);
    }
    .previous {
      justify-self: start;
    }
    .next {
      grid-column: 3;
      justify-self: end;
    }
    .where {
      grid-column: 2;
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
      text-align: center;
    }
    /* No room for all three beside each other. */
    @media (max-width: 30rem) {
      nav {
        grid-template-columns: 1fr 1fr;
      }
      .where {
        grid-column: 1 / -1;
        grid-row: 1;
      }
      .next {
        grid-column: 2;
      }
    }
  `,
})
export class Pager {
  readonly page = input.required<number>();
  readonly total = input.required<number>();
  readonly size = input.required<number>();
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size())));
}
