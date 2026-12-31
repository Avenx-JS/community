import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, ElementRef, inject, input, resource, viewChild } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatCard } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { communitiesFindOne } from '../../core/api/generated/fn/communities/communities-find-one';
import { communitiesGetStats } from '../../core/api/generated/fn/communities/communities-get-stats';
import { communitiesListModerators } from '../../core/api/generated/fn/communities/communities-list-moderators';
import { communityRulesGetCurrent } from '../../core/api/generated/fn/communities/community-rules-get-current';
import { communityPostsFindAll } from '../../core/api/generated/fn/posts/community-posts-find-all';
import { MediaUrls } from '../../core/api/media-urls';
import { asGuest, Session } from '../../core/auth/session';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { focusOnChange } from '../../core/navigation/focus-on-change';
import { restoreScroll } from '../../core/navigation/restore-scroll';
import { PostCard } from '../../core/posts/post-card';
import { POST_SORTS, POST_TIMES, readPostOrder } from '../../core/posts/post-order';
import { keepShown } from '../../core/rendering/keep-shown';
import { notFoundStatus } from '../../core/rendering/not-found-status';
import { describePage } from '../../core/rendering/page-meta';
import { EmptyState } from '../../shared/states/empty-state';
import { ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Avatar } from '../../shared/ui/avatar';
import { Badge } from '../../shared/ui/badge';
import { ChoiceLinks } from '../../shared/ui/choice-links';
import { hueOf } from '../../shared/ui/hue';
import { Icon } from '../../shared/ui/icon';
import { Pager, readPage } from '../../shared/ui/pager';
import { Skeleton } from '../../shared/ui/skeleton';
import { CommunityBadges } from './community-badges';
import { Membership } from './membership';

const PAGE_SIZE = 20;
const SHOWN_MODERATORS = 10;
// The most the API returns at once. More than are shown, to know whether the
// user is one of them.
const LOADED_MODERATORS = 100;
const PREVIEW_LENGTH = 160;

/**
 * A community: what it is about, its rules and moderators, and its posts. The
 * description and the rules are the same for everyone; the rest of a private
 * community is for its members.
 */
@Component({
  selector: 'app-community-page',
  imports: [
    Avatar,
    Badge,
    ChoiceLinks,
    CommunityBadges,
    DatePipe,
    DecimalPipe,
    EmptyState,
    ErrorState,
    Icon,
    LoadingState,
    MatButton,
    MatCard,
    Membership,
    Pager,
    PostCard,
    RouterLink,
    Skeleton,
  ],
  template: `
    <header [class.plain]="!community.hasValue()" [style.--hue]="hue()">
      @if (banner(); as banner) {
        <img class="banner" alt="" width="1536" height="384" [src]="banner" />
      } @else if (community.hasValue()) {
        <div class="banner"></div>
      }
      <div class="head">
        @if (community.hasValue()) {
          <app-avatar size="large" shape="square" [name]="community.value().name" [src]="icon()" />
        }
        <div class="title">
          <h1>{{ heading() }}</h1>
          @if (community.hasValue()) {
            <app-community-badges [community]="community.value()" />
          }
        </div>
        @if (community.hasValue()) {
          <app-membership
            [community]="community.value()"
            [moderates]="moderates()"
            (changed)="reloadForViewer()"
          />
        }
      </div>
    </header>

    @if (notFound()) {
      <p>There is no community with this name, or it is no longer available.</p>
      <p><a routerLink="/communities">All communities</a></p>
    } @else if (community.error(); as error) {
      <app-error-state [error]="describe(error)" (retry)="community.reload()" />
    } @else if (community.hasValue()) {
      <div class="columns">
        <section class="stack" aria-labelledby="posts-heading">
          <div class="posts-head">
            <h2 id="posts-heading" #postsHeading>Posts</h2>
            @if (session.user() && !locked()) {
              <a
                matButton="filled"
                routerLink="/create-post"
                [queryParams]="{ community: community.value().name }"
              >
                <app-icon matButtonIcon name="add" />
                Create post
              </a>
            }
          </div>
          @if (locked()) {
            <app-empty-state
              icon="lock"
              message="This community is private. Only members can see its posts and moderators."
            />
          } @else {
            <div class="controls">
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
                <app-empty-state
                  [message]="query().page > 1 ? 'There are no more posts.' : 'No posts yet.'"
                />
              } @else {
                <ol class="posts" aria-label="Posts">
                  @for (post of list.items; track post.id) {
                    <li><app-post-card [post]="post" [showCommunity]="false" /></li>
                  }
                </ol>
              }
              <app-pager [page]="query().page" [total]="list.total" [size]="pageSize" />
            } @else if (!session.presumedGuest()) {
              <!-- See the home page: anything else would discard the page from the server. -->
              <app-loading-state label="Loading posts…">
                @for (row of [1, 2, 3]; track row) {
                  <app-skeleton [lines]="3" />
                }
              </app-loading-state>
            }
          }
        </section>

        <aside aria-label="About this community">
          <mat-card class="about" appearance="outlined">
            @if (community.value().description; as description) {
              <p class="text">{{ description }}</p>
            }
            <dl>
              @if (stats(); as stats) {
                <div>
                  <dt>Members</dt>
                  <dd>{{ stats.member_count | number }}</dd>
                </div>
                <div>
                  <dt>Posts</dt>
                  <dd>{{ stats.post_count | number }}</dd>
                </div>
              }
              <div>
                <dt>Created</dt>
                <dd>
                  <time [attr.datetime]="community.value().created_at">{{
                    community.value().created_at | date: 'mediumDate'
                  }}</time>
                </dd>
              </div>
            </dl>
          </mat-card>

          <mat-card appearance="outlined">
            <section class="stack" aria-labelledby="rules-heading">
              <h2 id="rules-heading">Rules</h2>
              @if (rules.error(); as error) {
                <app-error-state [error]="describe(error)" (retry)="rules.reload()" />
              } @else if (rules.hasValue()) {
                @if (rules.value().items.length > 0) {
                  <ol class="rules">
                    @for (rule of rules.value().items; track rule.position) {
                      <li>
                        <h3>{{ rule.title }}</h3>
                        @if (rule.body) {
                          <p class="text">{{ rule.body }}</p>
                        }
                      </li>
                    }
                  </ol>
                } @else {
                  <p>This community has no rules of its own.</p>
                }
              }
            </section>
          </mat-card>

          @if (!locked()) {
            <mat-card appearance="outlined">
              <section class="stack" aria-labelledby="moderators-heading">
                <h2 id="moderators-heading">Moderators</h2>
                @if (moderatorList.error(); as error) {
                  <app-error-state [error]="describe(error)" (retry)="moderatorList.reload()" />
                } @else if (team(); as team) {
                  <ul class="moderators">
                    @for (person of team.shown; track person.username) {
                      <li>
                        <app-avatar [name]="person.username" />
                        <a [routerLink]="['/users', person.username]">{{ person.username }}</a>
                        @if (person.role === 'creator') {
                          <app-badge tone="accent">Creator</app-badge>
                        }
                      </li>
                    }
                  </ul>
                  @if (team.more > 0) {
                    <p>and {{ team.more | number }} more</p>
                  }
                }
              </section>
            </mat-card>
          }
        </aside>
      </div>
    } @else if (!session.presumedGuest()) {
      <app-loading-state label="Loading the community…">
        <app-skeleton [lines]="4" />
      </app-loading-state>
    }
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
      max-inline-size: 68rem;
      margin-inline: auto;
      overflow-wrap: anywhere;
    }
    header:not(.plain) {
      overflow: hidden;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 28px;
      background: var(--mat-sys-surface);
    }
    .banner {
      display: block;
      inline-size: 100%;
      block-size: clamp(6rem, 18vw, 11rem);
      object-fit: cover;
      /* The colour of the letter in the avatar, for one without a picture. */
      background: linear-gradient(
        120deg,
        light-dark(oklch(0.82 0.1 var(--hue)), oklch(0.42 0.11 var(--hue))),
        light-dark(oklch(0.72 0.14 calc(var(--hue) + 50)), oklch(0.32 0.1 calc(var(--hue) + 50)))
      );
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3) var(--space-4);
    }
    header:not(.plain) .head {
      padding: 0 var(--space-4) var(--space-4);
    }
    .head app-avatar {
      box-sizing: content-box;
      align-self: start;
      margin-block-start: -2.5rem;
      border: 4px solid var(--mat-sys-surface);
    }
    .title {
      display: grid;
      flex: 1 1 8rem;
      gap: var(--space-1);
      min-inline-size: 0;
      padding-block-start: var(--space-3);
    }
    .text {
      white-space: pre-line;
    }
    .columns {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-6);
      margin-block-start: var(--space-6);
    }
    .controls {
      display: grid;
      gap: var(--space-1);
    }
    .posts-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
    }
    .posts,
    .moderators {
      display: grid;
      gap: var(--space-4);
      padding: 0;
      list-style: none;
    }
    aside {
      display: grid;
      gap: var(--space-4);
    }
    mat-card {
      padding: var(--space-6);
    }
    .about {
      gap: var(--space-4);
    }
    aside h2 {
      font-size: 1.0625rem;
    }
    dl {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3) var(--space-6);
    }
    dl div {
      display: flex;
      flex-direction: column-reverse;
    }
    dt {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.8125rem;
    }
    dd {
      font-size: 1.0625rem;
      font-weight: 700;
    }
    .rules {
      display: grid;
      gap: var(--space-3);
      padding-inline-start: var(--space-6);
    }
    .rules li::marker {
      color: var(--mat-sys-primary);
      font-weight: 700;
    }
    .rules p {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.9375rem;
    }
    .moderators {
      gap: var(--space-3);
    }
    .moderators li {
      display: flex;
      align-items: center;
      gap: var(--space-3);
    }
    .moderators a {
      color: var(--mat-sys-on-surface);
      font-weight: 600;
      text-decoration: none;
    }
    .moderators a:hover {
      text-decoration: underline;
    }
    @media (min-width: 40rem) {
      header:not(.plain) .head {
        padding-inline: var(--space-6);
      }
    }
    @media (min-width: 72rem) {
      .columns {
        grid-template-columns: minmax(0, 1fr) 20rem;
        align-items: start;
      }
    }
  `,
})
export class CommunityPage {
  private readonly api = inject(Api);
  private readonly media = inject(MediaUrls);
  protected readonly session = inject(Session);
  protected readonly describe = describeError;
  protected readonly sorts = POST_SORTS;
  protected readonly times = POST_TIMES;
  protected readonly pageSize = PAGE_SIZE;

  /** From the address. */
  readonly name = input.required<string>();
  // From the query; anything unknown counts as the default.
  readonly sort = input<string>();
  readonly time = input<string>();
  readonly page = input<string>();

  protected readonly query = computed(() => ({
    ...readPostOrder(this.sort(), this.time()),
    page: readPage(this.page()),
  }));

  // The same for everyone, so it does not wait for the session.
  protected readonly community = resource({
    params: () => this.name(),
    loader: ({ params: name }) => this.api.invoke(communitiesFindOne, { name }, asGuest()),
  });
  protected readonly notFound = computed(
    () => failureOf(this.community.error()).kind === 'not-found',
  );
  /** Its name as the API spells it: the address may differ in case. */
  private readonly loadedName = computed(() =>
    this.community.hasValue() ? this.community.value().name : undefined,
  );
  protected readonly rules = resource({
    params: () => this.loadedName(),
    loader: ({ params: name }) => this.api.invoke(communityRulesGetCurrent, { name }, asGuest()),
  });

  private readonly isPrivate = computed(
    () => this.community.hasValue() && this.community.value().visibility === 'private',
  );
  private readonly user = computed(() => this.session.user()?.id ?? null);

  // What only members of a private community see: nothing to ask for as a guest.
  private readonly viewer = computed(
    () => {
      const name = this.loadedName();
      const known = this.session.settled() || this.session.presumedGuest();
      const user = this.user();
      return name !== undefined && known && !(this.isPrivate() && user === null)
        ? { name, user }
        : undefined;
    },
    { equal: (a, b) => a?.name === b?.name && a?.user === b?.user },
  );
  private readonly postsRequest = computed(() => {
    const viewer = this.viewer();
    return viewer && { ...viewer, ...this.query() };
  });
  protected readonly posts = resource({
    params: () => this.postsRequest(),
    loader: ({ params: { name, sort, time, page } }) =>
      this.api.invoke(
        communityPostsFindAll,
        { name, sort, page, limit: PAGE_SIZE, ...(sort === 'top' ? { time } : {}) },
        this.context(),
      ),
  });
  protected readonly moderatorList = resource({
    params: () => this.viewer(),
    loader: ({ params: { name } }) =>
      this.api.invoke(
        communitiesListModerators,
        { name, limit: LOADED_MODERATORS },
        this.context(),
      ),
  });
  private readonly statsResource = resource({
    params: () => this.viewer(),
    loader: ({ params: { name } }) =>
      this.api.invoke(communitiesGetStats, { name }, this.context()),
  });

  protected readonly list = keepShown(
    this.posts,
    () => JSON.stringify([this.loadedName(), this.query()]),
    this.user,
  );
  private readonly moderators = keepShown(
    this.moderatorList,
    () => this.loadedName() ?? '',
    this.user,
  );
  // Left out if they cannot be loaded: the page works without them.
  protected readonly stats = keepShown(
    this.statsResource,
    () => this.loadedName() ?? '',
    this.user,
  );

  protected readonly locked = computed(() => {
    if (!this.isPrivate()) {
      return false;
    }
    if (this.user() === null) {
      return this.session.settled() || this.session.presumedGuest();
    }
    // Whichever answers first.
    return [this.posts.error(), this.moderatorList.error()].some((error) => {
      const failure = failureOf(error);
      return failure.kind === 'forbidden' && failure.reason === 'private_community';
    });
  });
  protected readonly team = computed(() => {
    const list = this.moderators();
    if (!list) {
      return null;
    }
    const shown = list.items.slice(0, SHOWN_MODERATORS);
    return {
      shown: list.creator ? [list.creator, ...shown] : shown,
      more: list.total - shown.length,
    };
  });
  protected readonly moderates = computed(() => {
    const username = this.session.user()?.username;
    return !!this.moderators()?.items.some((moderator) => moderator.username === username);
  });

  protected readonly heading = computed(() =>
    this.notFound() ? 'Community not found' : (this.loadedName() ?? this.name()),
  );
  protected readonly hue = computed(() => hueOf(this.heading()));
  // Without the pictures of an NSFW community: nobody has been asked yet.
  protected readonly icon = computed(() => this.picture('icon'));
  protected readonly banner = computed(() => this.picture('banner'));

  private readonly postsHeading = viewChild<ElementRef<HTMLElement>>('postsHeading');

  constructor() {
    restoreScroll(() => this.posts.hasValue() || this.locked());
    focusOnChange(() => this.query().page, this.postsHeading);
    notFoundStatus(this.notFound);
    describePage(() => {
      if (this.notFound()) {
        return { title: 'Community not found' };
      }
      if (!this.community.hasValue()) {
        return {};
      }
      const { name, description, visibility, nsfw } = this.community.value();
      if (visibility === 'private') {
        // Link previews are made for guests.
        return { title: this.user() === null ? 'Private community' : name };
      }
      if (nsfw) {
        return { title: name };
      }
      const { sort, page } = this.query();
      const address = `/communities/${name}`;
      return {
        title: name,
        description: description ? preview(description) : `Posts in ${name}.`,
        // Another order shows the same posts.
        indexedAs: sort === 'new' && page > 1 ? `${address}?page=${page}` : address,
      };
    });
  }

  /** After joining or leaving. */
  protected reloadForViewer(): void {
    this.statsResource.reload();
    if (this.isPrivate()) {
      this.posts.reload();
      this.moderatorList.reload();
    }
  }

  private context() {
    return this.session.presumedGuest() ? asGuest() : undefined;
  }

  private picture(kind: 'icon' | 'banner'): string | null {
    if (!this.community.hasValue() || this.community.value().nsfw) {
      return null;
    }
    const media = this.community.value()[kind];
    return media ? this.media.of(media) : null;
  }
}

/** The start of a text, on one line. */
function preview(text: string): string {
  const characters = [...text.replace(/\s+/g, ' ').trim()];
  return characters.length > PREVIEW_LENGTH
    ? `${characters
        .slice(0, PREVIEW_LENGTH - 1)
        .join('')
        .trimEnd()}…`
    : characters.join('');
}
