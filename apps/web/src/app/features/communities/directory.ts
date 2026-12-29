import { Component, computed, ElementRef, inject, input, resource, viewChild } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatCard } from '@angular/material/card';
import { MatFormField, MatLabel, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { communitiesFindAll } from '../../core/api/generated/fn/communities/communities-find-all';
import { asGuest, Session } from '../../core/auth/session';
import { describeError } from '../../core/errors/describe-error';
import { focusOnChange } from '../../core/navigation/focus-on-change';
import { restoreScroll } from '../../core/navigation/restore-scroll';
import { keepShown } from '../../core/rendering/keep-shown';
import { describePage } from '../../core/rendering/page-meta';
import { EmptyState } from '../../shared/states/empty-state';
import { ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Avatar } from '../../shared/ui/avatar';
import { Choice, ChoiceLinks, pick } from '../../shared/ui/choice-links';
import { Icon } from '../../shared/ui/icon';
import { Pager, readPage } from '../../shared/ui/pager';
import { Skeleton } from '../../shared/ui/skeleton';
import { CommunityBadges } from './community-badges';

const PAGE_SIZE = 20;
// The limit of the API (communities/dto).
const MAX_SEARCH = 100;

const SORTS = [
  { label: 'New', value: 'new' },
  { label: 'Name', value: 'name' },
  { label: 'Members', value: 'members' },
] as const satisfies readonly Choice[];

/** All communities, to search and sort. What selects them is in the query, so a link opens the same list. */
@Component({
  selector: 'app-directory',
  imports: [
    Avatar,
    Icon,
    MatButton,
    MatCard,
    MatFormField,
    MatIconButton,
    MatInput,
    MatLabel,
    MatPrefix,
    MatSuffix,
    ChoiceLinks,
    CommunityBadges,
    EmptyState,
    ErrorState,
    LoadingState,
    Pager,
    RouterLink,
    Skeleton,
  ],
  template: `
    <header>
      <h1 #heading>Communities</h1>
      <a matButton="filled" routerLink="/create-community">
        <app-icon matButtonIcon name="add" />
        Create a community
      </a>
    </header>

    <!-- With an address of its own, the form works before the scripts are loaded. -->
    <form
      role="search"
      method="get"
      action="/communities"
      (submit)="$event.preventDefault(); find(term.value)"
    >
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Search by name or description</mat-label>
        <app-icon matPrefix name="search" />
        <input
          #term
          matInput
          id="community-search"
          name="search"
          type="search"
          autocomplete="off"
          [attr.maxlength]="maxSearch"
          [value]="query().search"
        />
        <button matSuffix matIconButton class="search" type="submit" aria-label="Search">
          <app-icon name="arrow_forward" />
        </button>
      </mat-form-field>
      @if (query().sort !== 'new') {
        <input type="hidden" name="sort" [value]="query().sort" />
      }
    </form>
    <app-choice-links
      label="Sort"
      param="sort"
      defaultValue="new"
      [choices]="sorts"
      [current]="query().sort"
      [reset]="{ page: null }"
    />

    @if (communities.error(); as error) {
      <app-error-state [error]="describe(error)" (retry)="communities.reload()" />
    } @else if (list(); as list) {
      @if (query().search) {
        <p role="status">
          {{ list.total === 1 ? '1 community' : list.total + ' communities' }} found for “{{
            query().search
          }}”.
          <a
            [routerLink]="[]"
            [queryParams]="{ search: null, page: null }"
            queryParamsHandling="merge"
            >Show all</a
          >
        </p>
      }
      @if (list.items.length > 0) {
        <ol class="communities" aria-label="Communities">
          @for (community of list.items; track community.id) {
            <li>
              <mat-card appearance="outlined">
                <app-avatar size="medium" shape="square" [name]="community.name" />
                <div class="about">
                  <h2>
                    <a [routerLink]="['/communities', community.name]">{{ community.name }}</a>
                  </h2>
                  <app-community-badges [community]="community" />
                  @if (community.description) {
                    <p class="description">{{ community.description }}</p>
                  }
                </div>
              </mat-card>
            </li>
          }
        </ol>
      } @else if (query().page > 1) {
        <app-empty-state icon="groups" message="There are no more communities." />
      } @else if (!query().search) {
        <app-empty-state icon="groups" message="There are no communities yet." />
      }
      <app-pager [page]="query().page" [total]="list.total" [size]="pageSize" />
    } @else if (!session.presumedGuest()) {
      <!-- See the home page: anything else would discard the page from the server. -->
      <app-loading-state label="Loading communities…">
        @for (row of [1, 2, 3]; track row) {
          <app-skeleton [lines]="2" />
        }
      </app-loading-state>
    }
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
      max-inline-size: 60rem;
      margin-inline: auto;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
    }
    mat-form-field {
      inline-size: 100%;
    }
    mat-form-field app-icon[matPrefix] {
      padding-inline: var(--space-4) var(--space-3);
      color: var(--mat-sys-on-surface-variant);
    }
    .search {
      margin-inline-end: var(--space-1);
    }
    [role='status'] {
      overflow-wrap: anywhere;
    }
    .communities {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
      gap: var(--space-4);
      padding: 0;
      list-style: none;
    }
    mat-card {
      position: relative;
      flex-direction: row;
      gap: var(--space-4);
      block-size: 100%;
      padding: var(--space-4);
      transition: border-color 150ms;
    }
    mat-card:hover {
      border-color: var(--mat-sys-outline);
    }
    .about {
      display: grid;
      align-content: start;
      gap: var(--space-1);
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }
    h2 {
      font-size: 1.125rem;
    }
    h2 a {
      color: var(--mat-sys-on-surface);
      text-decoration: none;
    }
    /* The whole card opens the community. */
    h2 a::after {
      position: absolute;
      inset: 0;
      border-radius: inherit;
      content: '';
    }
    .description {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.9375rem;
    }
  `,
})
export class Directory {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly session = inject(Session);
  protected readonly describe = describeError;
  protected readonly sorts = SORTS;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly maxSearch = MAX_SEARCH;

  // From the query; anything unknown counts as the default.
  readonly search = input<string>();
  readonly sort = input<string>();
  readonly page = input<string>();

  protected readonly query = computed(() => ({
    search: (this.search() ?? '').trim().slice(0, MAX_SEARCH),
    sort: pick(SORTS, this.sort(), 'new'),
    page: readPage(this.page()),
  }));

  // The preferences of the user decide whether NSFW communities are listed.
  private readonly request = computed(
    () =>
      this.session.settled() || this.session.presumedGuest()
        ? { ...this.query(), user: this.session.user()?.id ?? null }
        : undefined,
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  protected readonly communities = resource({
    params: () => this.request(),
    loader: ({ params: { search, sort, page } }) =>
      this.api.invoke(
        communitiesFindAll,
        { sort, page, limit: PAGE_SIZE, ...(search ? { search } : {}) },
        this.session.presumedGuest() ? asGuest() : undefined,
      ),
  });
  protected readonly list = keepShown(
    this.communities,
    () => JSON.stringify(this.query()),
    () => this.session.user()?.id ?? null,
  );

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  constructor() {
    restoreScroll(() => this.communities.hasValue());
    focusOnChange(() => this.query().page, this.heading);
    describePage(() => {
      const { search, sort, page } = this.query();
      return {
        title: search ? `Communities matching “${search}”` : undefined,
        description: 'Find a community on Avenx.js Community and join it.',
        // The results of a search are for the one who searched. Another order
        // shows the same communities.
        indexedAs: search
          ? undefined
          : sort === 'new' && page > 1
            ? `/communities?page=${page}`
            : '/communities',
      };
    });
  }

  protected find(term: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { search: term.trim() || null, page: null },
      queryParamsHandling: 'merge',
    });
  }
}
