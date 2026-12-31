import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  resource,
  untracked,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatCard } from '@angular/material/card';
import { ErrorStateMatcher } from '@angular/material/core';
import {
  MatError,
  MatFormField,
  MatLabel,
  MatPrefix,
  MatSuffix,
} from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import {
  searchSearch,
  SearchSearch$Params,
} from '../../core/api/generated/fn/search/search-search';
import {
  CommentSearchResultListResponse,
  CommunitySearchResultListResponse,
  PostSearchResultListResponse,
  UserSearchResultListResponse,
} from '../../core/api/generated/models';
import { MediaUrls } from '../../core/api/media-urls';
import { Session } from '../../core/auth/session';
import { focusOnChange } from '../../core/navigation/focus-on-change';
import { restoreScroll } from '../../core/navigation/restore-scroll';
import { PostCard } from '../../core/posts/post-card';
import { describePage } from '../../core/rendering/page-meta';
import { MentionText } from '../../shared/content/mention-text';
import { RelativeTime } from '../../shared/content/relative-time';
import { EmptyState } from '../../shared/states/empty-state';
import { ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Avatar } from '../../shared/ui/avatar';
import { Badge } from '../../shared/ui/badge';
import { ChoiceLinks, pick } from '../../shared/ui/choice-links';
import { Icon } from '../../shared/ui/icon';
import { Pager } from '../../shared/ui/pager';
import { Skeleton } from '../../shared/ui/skeleton';
import {
  isContentSearchType,
  mapSearchApiError,
  parseSearchPage,
  SEARCH_MAX_LENGTH,
  SEARCH_MAX_RESULTS,
  SEARCH_PAGE_SIZE,
  SEARCH_SORTS,
  SEARCH_TYPES,
  toUtcNextDayStartIso,
  toUtcStartIso,
  validateSearchQuery,
} from './search-query';

/** Browser-rendered search across posts, communities, users, and comments. */
@Component({
  selector: 'app-search-page',
  imports: [
    Avatar,
    Badge,
    ChoiceLinks,
    DatePipe,
    EmptyState,
    ErrorState,
    Icon,
    LoadingState,
    MatButton,
    MatCard,
    MatError,
    MatFormField,
    MatIconButton,
    MatInput,
    MatLabel,
    MatPrefix,
    MatSuffix,
    MentionText,
    Pager,
    PostCard,
    ReactiveFormsModule,
    RelativeTime,
    RouterLink,
    Skeleton,
  ],
  template: `
    <h1 #heading>Search</h1>

    <form
      role="search"
      method="get"
      action="/search"
      class="search-form"
      novalidate
      (submit)="$event.preventDefault(); applySearch()"
    >
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Search communities, posts, users, and comments</mat-label>
        <app-icon matPrefix name="search" />
        <input
          matInput
          id="search-q"
          name="q"
          type="search"
          autocomplete="off"
          [attr.maxlength]="maxLength"
          [errorStateMatcher]="qErrorMatcher"
          [formControl]="qControl"
        />
        <button matSuffix matIconButton class="search-submit" type="submit" aria-label="Search">
          <app-icon name="arrow_forward" />
        </button>
        @if (hasQuery() && validationErrors().q; as error) {
          <mat-error>{{ error }}</mat-error>
        }
      </mat-form-field>
    </form>

    <div class="controls">
      <app-choice-links
        label="Type"
        param="type"
        defaultValue="posts"
        [choices]="types"
        [current]="query().type"
        [reset]="typeReset()"
      />
      <app-choice-links
        label="Sort"
        param="sort"
        defaultValue="relevance"
        [choices]="sorts"
        [current]="query().sort"
        [reset]="{ page: null }"
      />
    </div>

    @if (showContentFilters()) {
      <mat-card class="filters-card" appearance="outlined">
        <form
          class="filters-form"
          aria-label="Content filters"
          novalidate
          (submit)="$event.preventDefault(); applySearch()"
        >
          <div class="filters-grid">
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>Community</mat-label>
              <input
                matInput
                id="search-community"
                name="community"
                type="text"
                autocomplete="off"
                [formControl]="communityControl"
              />
            </mat-form-field>

            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>Author</mat-label>
              <input
                matInput
                id="search-author"
                name="author"
                type="text"
                autocomplete="off"
                [formControl]="authorControl"
              />
            </mat-form-field>

            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>From date</mat-label>
              <input
                matInput
                id="search-from"
                name="from"
                type="date"
                [formControl]="fromControl"
              />
            </mat-form-field>

            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>To date</mat-label>
              <input matInput id="search-to" name="to" type="date" [formControl]="toControl" />
            </mat-form-field>
          </div>

          @if (validationErrors().community; as communityError) {
            <p class="filter-error" role="alert">{{ communityError }}</p>
          }
          @if (validationErrors().author; as authorError) {
            <p class="filter-error" role="alert">{{ authorError }}</p>
          }
          @if (validationErrors().dates; as dateError) {
            <p class="filter-error" role="alert">{{ dateError }}</p>
          }

          <div class="filter-actions">
            <button matButton="filled" type="submit">Apply filters</button>
            @if (hasFilters()) {
              <a
                matButton="outlined"
                [routerLink]="[]"
                queryParamsHandling="merge"
                [queryParams]="{
                  community: null,
                  author: null,
                  from: null,
                  to: null,
                  page: null,
                }"
              >
                Clear filters
              </a>
            }
          </div>
        </form>
      </mat-card>
    }

    @if (!hasQuery()) {
      <app-empty-state icon="search" message="Enter at least 3 characters to search." />
    } @else if (hasValidationErrors()) {
      <app-empty-state
        icon="search"
        message="Fix the highlighted search field or filter to see results."
      />
    } @else if (results.error(); as error) {
      <app-error-state [error]="describeApiError(error)" (retry)="results.reload()" />
    } @else if (results.hasValue()) {
      @let envelope = results.value();
      <p role="status" class="summary">
        {{ summaryText(envelope.total) }}
      </p>

      @if (envelope.items.length === 0) {
        <app-empty-state
          icon="search"
          [message]="
            query().page > 1
              ? 'There are no more results.'
              : 'No results found for “' + query().q + '”.'
          "
        />
      } @else if (postResults(); as posts) {
        <ol class="results" aria-label="Post results">
          @for (post of posts.items; track post.id) {
            <li><app-post-card [post]="post" /></li>
          }
        </ol>
      } @else if (communityResults(); as communities) {
        <ol class="results grid" aria-label="Community results">
          @for (community of communities.items; track community.id) {
            <li>
              <mat-card class="community-card" appearance="outlined">
                <app-avatar size="medium" shape="square" [name]="community.name" />
                <div class="about">
                  <h2>
                    <a [routerLink]="['/communities', community.name]">{{ community.name }}</a>
                  </h2>
                  <div class="badges">
                    @switch (community.visibility) {
                      @case ('restricted') {
                        <app-badge>Restricted</app-badge>
                      }
                      @case ('private') {
                        <app-badge>Private</app-badge>
                      }
                    }
                    @if (community.nsfw) {
                      <app-badge tone="danger">NSFW</app-badge>
                    }
                  </div>
                  @if (community.description) {
                    <p class="clamped">{{ community.description }}</p>
                  }
                </div>
              </mat-card>
            </li>
          }
        </ol>
      } @else if (userResults(); as users) {
        <ol class="results grid" aria-label="User results">
          @for (person of users.items; track person.username) {
            <li>
              <mat-card class="user-card" appearance="outlined">
                <app-avatar
                  size="medium"
                  [name]="person.username"
                  [src]="person.avatar ? mediaUrls.of(person.avatar) : null"
                />
                <div class="about">
                  <h2>
                    <a [routerLink]="['/users', person.username]">{{
                      person.display_name || person.username
                    }}</a>
                  </h2>
                  <p class="muted">&#64;{{ person.username }}</p>
                  @if (person.bio) {
                    <p class="clamped"><app-mention-text [text]="person.bio" /></p>
                  }
                </div>
              </mat-card>
            </li>
          }
        </ol>
      } @else if (commentResults(); as comments) {
        <ol class="results" aria-label="Comment results">
          @for (comment of comments.items; track comment.id) {
            <li>
              <mat-card class="comment-card" appearance="outlined">
                <article>
                  <p class="where">
                    <a class="community" [routerLink]="['/communities', comment.community_name]">{{
                      comment.community_name
                    }}</a>
                    <span aria-hidden="true"> · </span>
                    <a
                      [routerLink]="['/posts', comment.post_id]"
                      [fragment]="'comment-' + comment.id"
                      >{{ comment.post_title }}</a
                    >
                    <span aria-hidden="true"> · </span>
                    <time
                      [attr.datetime]="comment.created_at"
                      [title]="comment.created_at | date: 'medium'"
                      >{{ comment.created_at | relativeTime }}</time
                    >
                  </p>
                  <p class="comment-body"><app-mention-text [text]="comment.content" /></p>
                  <p class="muted">
                    <span>{{ comment.upvotes }} upvotes</span>
                    <span aria-hidden="true"> · </span>
                    <span>{{ comment.downvotes }} downvotes</span>
                  </p>
                </article>
              </mat-card>
            </li>
          }
        </ol>
      }

      <app-pager [page]="query().page" [total]="cappedTotal(envelope.total)" [size]="pageSize" />
    } @else {
      <app-loading-state label="Searching…">
        @for (row of [1, 2, 3]; track row) {
          <app-skeleton [lines]="3" />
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
    .search-form mat-form-field {
      inline-size: 100%;
    }
    .search-form app-icon[matPrefix] {
      padding-inline: var(--space-4) var(--space-3);
      color: var(--mat-sys-on-surface-variant);
    }
    .search-submit {
      margin-inline-end: var(--space-1);
    }
    .controls {
      display: grid;
      gap: var(--space-1);
    }
    .filters-card {
      padding: var(--space-4);
    }
    .filters-form {
      display: grid;
      gap: var(--space-3);
    }
    .filters-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
      gap: var(--space-3);
    }
    .filters-grid mat-form-field {
      inline-size: 100%;
    }
    .filter-error {
      color: var(--mat-sys-error);
      font-size: 0.875rem;
    }
    .filter-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .summary {
      color: var(--mat-sys-on-surface-variant);
      overflow-wrap: anywhere;
    }
    .results {
      display: grid;
      gap: var(--space-4);
      padding: 0;
      list-style: none;
    }
    .results.grid {
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
    }
    .community-card,
    .user-card {
      position: relative;
      flex-direction: row;
      gap: var(--space-4);
      block-size: 100%;
      padding: var(--space-4);
      transition: border-color 150ms;
    }
    .community-card:hover,
    .user-card:hover {
      border-color: var(--mat-sys-outline);
    }
    .about {
      display: grid;
      align-content: start;
      gap: var(--space-1);
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }
    .about h2 {
      font-size: 1.125rem;
    }
    .about h2 a {
      color: var(--mat-sys-on-surface);
      text-decoration: none;
    }
    .about h2 a::after {
      position: absolute;
      inset: 0;
      border-radius: inherit;
      content: '';
    }
    .badges {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .badges:empty {
      display: none;
    }
    .clamped {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.9375rem;
    }
    .comment-card article {
      display: grid;
      gap: var(--space-2);
      padding: var(--space-4);
      overflow-wrap: anywhere;
    }
    .where {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    .where a {
      color: var(--mat-sys-on-surface);
    }
    .community {
      font-weight: 600;
    }
    .comment-body {
      white-space: pre-wrap;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    @media (min-width: 40rem) {
      .comment-card article {
        padding: var(--space-4) var(--space-6);
      }
    }
  `,
})
export class SearchPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly session = inject(Session);
  protected readonly mediaUrls = inject(MediaUrls);

  protected readonly types = SEARCH_TYPES;
  protected readonly sorts = SEARCH_SORTS;
  protected readonly pageSize = SEARCH_PAGE_SIZE;
  protected readonly maxLength = SEARCH_MAX_LENGTH;
  protected readonly qErrorMatcher: ErrorStateMatcher = {
    isErrorState: () => this.hasQuery() && Boolean(this.validationErrors().q),
  };

  // Query params bound through withComponentInputBinding().
  readonly q = input<string>();
  readonly type = input<string>();
  readonly sort = input<string>();
  readonly community = input<string>();
  readonly author = input<string>();
  readonly from = input<string>();
  readonly to = input<string>();
  readonly page = input<string>();

  protected readonly qControl = new FormControl('', { nonNullable: true });
  protected readonly communityControl = new FormControl('', { nonNullable: true });
  protected readonly authorControl = new FormControl('', { nonNullable: true });
  protected readonly fromControl = new FormControl('', { nonNullable: true });
  protected readonly toControl = new FormControl('', { nonNullable: true });

  protected readonly query = computed(() => {
    const type = pick(SEARCH_TYPES, this.type(), 'posts');
    const contentType = isContentSearchType(type);
    return {
      q: (this.q() ?? '').trim(),
      type,
      sort: pick(SEARCH_SORTS, this.sort(), 'relevance'),
      community: contentType ? (this.community() ?? '').trim() : '',
      author: contentType ? (this.author() ?? '').trim() : '',
      from: contentType ? (this.from() ?? '').trim() : '',
      to: contentType ? (this.to() ?? '').trim() : '',
      page: parseSearchPage(this.page()),
    };
  });

  protected readonly hasQuery = computed(() => this.query().q.length > 0);
  protected readonly showContentFilters = computed(() => isContentSearchType(this.query().type));
  protected readonly hasFilters = computed(() => {
    const current = this.query();
    return Boolean(current.community || current.author || current.from || current.to);
  });

  protected readonly typeReset = computed(() => ({
    page: null,
    community: null,
    author: null,
    from: null,
    to: null,
  }));

  protected readonly validationErrors = computed(() => validateSearchQuery(this.query()));
  protected readonly hasValidationErrors = computed(
    () => this.hasQuery() && Object.keys(this.validationErrors()).length > 0,
  );

  private readonly requestParams = computed((): SearchSearch$Params | undefined => {
    if (!this.session.settled() || !this.hasQuery() || this.hasValidationErrors()) {
      return undefined;
    }
    const current = this.query();
    const params: SearchSearch$Params = {
      q: current.q,
      type: current.type,
      sort: current.sort,
      page: current.page,
      limit: SEARCH_PAGE_SIZE,
    };
    if (current.community) {
      params.community = current.community;
    }
    if (current.author) {
      params.author = current.author;
    }
    if (current.from) {
      params.from = toUtcStartIso(current.from);
    }
    if (current.to) {
      params.to = toUtcNextDayStartIso(current.to);
    }
    return params;
  });

  protected readonly results = resource({
    params: () => {
      const params = this.requestParams();
      return params ? { params, userId: this.session.user()?.id ?? null } : undefined;
    },
    loader: ({ params }) => this.api.invoke(searchSearch, params.params),
  });

  protected readonly postResults = computed((): PostSearchResultListResponse | null =>
    this.results.hasValue() && this.results.value().type === 'posts'
      ? (this.results.value() as PostSearchResultListResponse)
      : null,
  );
  protected readonly communityResults = computed((): CommunitySearchResultListResponse | null =>
    this.results.hasValue() && this.results.value().type === 'communities'
      ? (this.results.value() as CommunitySearchResultListResponse)
      : null,
  );
  protected readonly userResults = computed((): UserSearchResultListResponse | null =>
    this.results.hasValue() && this.results.value().type === 'users'
      ? (this.results.value() as UserSearchResultListResponse)
      : null,
  );
  protected readonly commentResults = computed((): CommentSearchResultListResponse | null =>
    this.results.hasValue() && this.results.value().type === 'comments'
      ? (this.results.value() as CommentSearchResultListResponse)
      : null,
  );

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  constructor() {
    restoreScroll(() => this.results.hasValue());
    focusOnChange(() => this.query().page, this.heading);
    describePage(() => ({
      title: this.hasQuery() ? `Search: ${this.query().q}` : 'Search',
    }));

    effect(() => {
      const current = this.query();
      untracked(() => {
        if (this.qControl.value !== current.q) {
          this.qControl.setValue(current.q);
        }
        if (this.communityControl.value !== current.community) {
          this.communityControl.setValue(current.community);
        }
        if (this.authorControl.value !== current.author) {
          this.authorControl.setValue(current.author);
        }
        if (this.fromControl.value !== current.from) {
          this.fromControl.setValue(current.from);
        }
        if (this.toControl.value !== current.to) {
          this.toControl.setValue(current.to);
        }
      });
    });
  }

  protected describeApiError(error: unknown) {
    const current = this.query();
    return mapSearchApiError(error, { community: current.community, author: current.author });
  }

  protected cappedTotal(total: number): number {
    return Math.min(total, SEARCH_MAX_RESULTS);
  }

  protected summaryText(total: number): string {
    const noun = total === 1 ? 'result' : 'results';
    const base = `${total.toLocaleString('en')} ${noun} found for “${this.query().q}”.`;
    return total > SEARCH_MAX_RESULTS
      ? `${base} Showing the first ${SEARCH_MAX_RESULTS.toLocaleString('en')} results.`
      : base;
  }

  protected applySearch(): void {
    const current = this.query();
    const contentType = isContentSearchType(current.type);
    const q = this.qControl.value.trim();
    const community = contentType ? this.communityControl.value.trim() : '';
    const author = contentType ? this.authorControl.value.trim() : '';
    const from = contentType ? this.fromControl.value.trim() : '';
    const to = contentType ? this.toControl.value.trim() : '';

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: q || null,
        type: current.type === 'posts' ? null : current.type,
        sort: current.sort === 'relevance' ? null : current.sort,
        community: community || null,
        author: author || null,
        from: from || null,
        to: to || null,
        page: null,
      },
    });
  }
}
