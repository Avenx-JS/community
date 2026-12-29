import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** The number in the `page` query parameter. Anything the API would refuse counts as 1. */
export function readPage(value: string | undefined): number {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1;
}

/** Links to the previous and next page, kept in the `page` query parameter. */
@Component({
  selector: 'app-pager',
  imports: [RouterLink],
  template: `
    @if (pages() > 1 || page() > 1) {
      <nav aria-label="Pages">
        @if (page() > 1) {
          <a
            [routerLink]="[]"
            queryParamsHandling="merge"
            [queryParams]="{ page: page() === 2 ? null : page() - 1 }"
            >Previous page</a
          >
        }
        <span class="where">Page {{ page() }} of {{ pages() }}</span>
        @if (page() < pages()) {
          <a [routerLink]="[]" queryParamsHandling="merge" [queryParams]="{ page: page() + 1 }"
            >Next page</a
          >
        }
      </nav>
    }
  `,
  styles: `
    nav {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-4);
    }
    a {
      display: inline-flex;
      align-items: center;
      min-block-size: var(--control-size);
    }
    .where {
      color: var(--color-muted);
      font-size: var(--text-sm);
    }
  `,
})
export class Pager {
  readonly page = input.required<number>();
  readonly total = input.required<number>();
  readonly size = input.required<number>();
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size())));
}
