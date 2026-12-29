import {
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  resource,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { feedFindFeed } from '../../core/api/generated/fn/posts/feed-find-feed';
import { postsFindAll } from '../../core/api/generated/fn/posts/posts-find-all';
import { subscriptionsFindAll } from '../../core/api/generated/fn/subscriptions/subscriptions-find-all';
import { PostListResponse } from '../../core/api/generated/models';
import { asGuest, Session } from '../../core/auth/session';
import { describeError } from '../../core/errors/describe-error';
import { restoreScroll } from '../../core/navigation/restore-scroll';
import { PostCard } from '../../core/posts/post-card';
import { POST_SORTS, POST_TIMES, readPostOrder } from '../../core/posts/post-order';
import { describePage } from '../../core/rendering/page-meta';
import { EmptyState } from '../../shared/states/empty-state';
import { ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Choice, ChoiceLinks, pick } from '../../shared/ui/choice-links';
import { Pager, readPage } from '../../shared/ui/pager';
import { Skeleton } from '../../shared/ui/skeleton';

const PAGE_SIZE = 20;

const SOURCES = [
  { label: 'Subscriptions', value: 'subscriptions' },
  { label: 'Following', value: 'following' },
  { label: 'Both', value: 'all' },
  // Not a feed: what guests see. The API knows the other three.
  { label: 'Public', value: 'public' },
] as const satisfies readonly Choice[];

interface ShownPosts {
  posts: PostListResponse | null;
  query: { sort: string; time: string; source: string; page: number };
  user: string | null;
}

/**
 * The start page: the feed of a signed-in user, the public posts for guests and
 * for users who choose them.
 * Both have the same shape, so one list shows them. Everything that selects
 * the posts is in the query, so a link opens the same list.
 */
@Component({
  selector: 'app-home',
  imports: [
    MatButton,
    ChoiceLinks,
    EmptyState,
    ErrorState,
    LoadingState,
    Pager,
    PostCard,
    RouterLink,
    Skeleton,
  ],
  template: `
    <h1 #headingRef>{{ heading() }}</h1>
    <div class="controls">
      @if (session.user()) {
        <app-choice-links
          label="Show"
          param="source"
          [choices]="sources"
          [current]="query().source"
          [reset]="{ page: null }"
        />
      }
      <app-choice-links
        label="Sort"
        param="sort"
        defaultValue="new"
        [choices]="sorts"
        [current]="query().sort"
        [reset]="{ page: null, time: null }"
      />
      @if (query().sort === 'top') {
        <app-choice-links
          label="From"
          param="time"
          defaultValue="all"
          [choices]="times"
          [current]="query().time"
          [reset]="{ page: null }"
        />
      }
    </div>

    @if (posts.error(); as error) {
      <app-error-state [error]="describe(error)" (retry)="posts.reload()" />
    } @else if (list(); as list) {
      @if (list.items.length === 0) {
        <app-empty-state [message]="emptyMessage()">
          @if (showsFeed() && query().page === 1) {
            <a
              #publicPosts
              matButton="outlined"
              [routerLink]="[]"
              queryParamsHandling="merge"
              [queryParams]="{ source: 'public' }"
              >Show all public posts</a
            >
          }
        </app-empty-state>
      } @else {
        <ol class="posts" aria-label="Posts">
          @for (post of list.items; track post.id) {
            <li><app-post-card [post]="post" /></li>
          }
        </ol>
      }
      <app-pager [page]="query().page" [total]="list.total" [size]="pageSize" />
    } @else if (!session.presumedGuest()) {
      <!-- On a page from the server the posts are there already. Rendering
           anything else first, if only for a moment, would discard them. -->
      <app-loading-state label="Loading posts…">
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
      max-inline-size: 46rem;
      margin-inline: auto;
    }
    .controls {
      display: grid;
      gap: var(--space-1);
    }
    .posts {
      display: grid;
      gap: var(--space-4);
      padding: 0;
      list-style: none;
    }
  `,
})
export class Home {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly session = inject(Session);
  protected readonly describe = describeError;
  protected readonly sorts = POST_SORTS;
  protected readonly times = POST_TIMES;
  protected readonly sources = SOURCES;
  protected readonly pageSize = PAGE_SIZE;

  // From the query; anything unknown counts as the default.
  readonly sort = input<string>();
  readonly time = input<string>();
  readonly source = input<string>();
  readonly page = input<string>();

  protected readonly query = computed(() => {
    return {
      ...readPostOrder(this.sort(), this.time()),
      source: pick(SOURCES, this.source(), 'subscriptions'),
      /** Nothing chosen: the plain address, such as after signing in. */
      isStart: !SOURCES.some(({ value }) => value === this.source()),
      page: readPage(this.page()),
    };
  });

  // Waits until it is known who is signed in, and loads again when that changes.
  // A page from the server shows what a guest sees meanwhile.
  private readonly request = computed(
    () =>
      this.session.settled() || this.session.presumedGuest()
        ? { ...this.query(), user: this.session.user()?.id ?? null }
        : undefined,
    // A guest stays a guest: no second request when that turns out to be right.
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  protected readonly posts = resource({
    params: () => this.request(),
    loader: async ({ params: { user, sort, time, source, page, isStart }, abortSignal }) => {
      const query = { sort, page, limit: PAGE_SIZE, ...(sort === 'top' ? { time } : {}) };
      if (!user || source === 'public') {
        return this.api.invoke(
          postsFindAll,
          query,
          this.session.presumedGuest() ? asGuest() : undefined,
        );
      }
      const feed = await this.api.invoke(feedFindFeed, { ...query, source });
      if (isStart && feed.total === 0 && (await this.hasNoSubscriptions())) {
        // Unless the user is on the way to another page, or has signed out.
        if (!abortSignal.aborted && !this.router.currentNavigation()) {
          await this.startWithPublicPosts();
        }
      }
      return feed;
    },
  });

  /**
   * The posts to show. When a guest turns out to be signed in, the public posts
   * stay until the feed is there, so that the page does not collapse.
   */
  protected readonly list = linkedSignal<ShownPosts, PostListResponse | null>({
    source: () => ({
      posts: this.posts.hasValue() ? this.posts.value() : null,
      query: this.query(),
      user: this.session.user()?.id ?? null,
    }),
    computation: ({ posts, query, user }, previous) => {
      if (posts) {
        return posts;
      }
      const replaced = previous?.source;
      if (!replaced || user === null || (replaced.user !== null && replaced.user !== user)) {
        return null;
      }
      // Also when startWithPublicPosts leads to the posts that are still shown.
      const samePublicPosts =
        replaced.posts === null &&
        query.source === 'public' &&
        query.sort === replaced.query.sort &&
        query.time === replaced.query.time &&
        query.page === replaced.query.page;
      return replaced.query === query || samePublicPosts ? previous.value : null;
    },
  });

  protected readonly showsFeed = computed(
    () => !!this.session.user() && this.query().source !== 'public',
  );
  protected readonly heading = computed(() => (this.showsFeed() ? 'Your feed' : 'Posts'));

  protected readonly emptyMessage = computed(() => {
    if (this.query().page > 1) {
      return 'There are no more posts.';
    }
    if (!this.showsFeed()) {
      return 'No posts yet.';
    }
    return {
      subscriptions:
        'Your feed shows posts from the communities you subscribe to, and there are none at the moment.',
      following:
        'Your feed shows posts from the people you follow, and there are none at the moment.',
      all: 'Your feed shows posts from your communities and the people you follow, and there are none at the moment.',
      public: '',
    }[this.query().source];
  });

  private readonly headingElement = viewChild.required<ElementRef<HTMLElement>>('headingRef');
  private readonly publicPosts = viewChild('publicPosts', { read: ElementRef<HTMLElement> });
  private readonly document = inject(DOCUMENT);

  constructor() {
    restoreScroll(() => this.posts.hasValue());
    describePage(() => {
      const { sort, page } = this.query();
      return {
        description: 'Public posts from the communities on Avenx.js Community.',
        // Another order shows the same posts.
        indexedAs: sort === 'new' && page > 1 ? `/?page=${page}` : '/',
      };
    });

    // The links to the next page and out of an empty feed disappear while it
    // loads, and would take the focus with them.
    let shownPage: number | null = null;
    effect(() => {
      const { page } = this.query();
      const leftEmptyFeed =
        this.document.activeElement !== null &&
        this.document.activeElement === untracked(this.publicPosts)?.nativeElement;
      if ((shownPage !== null && shownPage !== page) || leftEmptyFeed) {
        const heading = this.headingElement().nativeElement;
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
      shownPage = page;
    });
  }

  private async hasNoSubscriptions(): Promise<boolean> {
    try {
      return (await this.api.invoke(subscriptionsFindAll, { limit: 1 })).total === 0;
    } catch {
      // The empty feed leads to the public posts as well.
      return false;
    }
  }

  /** In the address, like every choice. Back leads to the page before, not to the empty feed. */
  private startWithPublicPosts(): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { source: 'public' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
