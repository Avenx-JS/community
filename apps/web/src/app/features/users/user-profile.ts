import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, resource, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatCard } from '@angular/material/card';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { userBlocksBlock } from '../../core/api/generated/fn/blocks/user-blocks-block';
import { userBlocksList } from '../../core/api/generated/fn/blocks/user-blocks-list';
import { userBlocksUnblock } from '../../core/api/generated/fn/blocks/user-blocks-unblock';
import { userFollowsFollow } from '../../core/api/generated/fn/users/user-follows-follow';
import { userFollowsStatus } from '../../core/api/generated/fn/users/user-follows-status';
import { userFollowsUnfollow } from '../../core/api/generated/fn/users/user-follows-unfollow';
import { usersGetUserProfile } from '../../core/api/generated/fn/users/users-get-user-profile';
import { usersListUserComments } from '../../core/api/generated/fn/users/users-list-user-comments';
import { usersListUserPosts } from '../../core/api/generated/fn/users/users-list-user-posts';
import { FollowStatusResponse } from '../../core/api/generated/models';
import { MediaUrls } from '../../core/api/media-urls';
import { loginUrl } from '../../core/auth/guards';
import { Session } from '../../core/auth/session';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { restoreScroll } from '../../core/navigation/restore-scroll';
import { PostCard } from '../../core/posts/post-card';
import { describePage } from '../../core/rendering/page-meta';
import { Toasts } from '../../core/toasts/toasts';
import { MentionText } from '../../shared/content/mention-text';
import { RelativeTime } from '../../shared/content/relative-time';
import { EmptyState } from '../../shared/states/empty-state';
import { ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Avatar } from '../../shared/ui/avatar';
import { Badge } from '../../shared/ui/badge';
import { Choice, ChoiceLinks, pick } from '../../shared/ui/choice-links';
import { hueOf } from '../../shared/ui/hue';
import { Icon } from '../../shared/ui/icon';
import { Pager } from '../../shared/ui/pager';
import { Skeleton } from '../../shared/ui/skeleton';

const PAGE_SIZE = 20;
const BLOCKED_PAGE_SIZE = 100;

const TABS = [
  { label: 'Posts', value: 'posts' },
  { label: 'Comments', value: 'comments' },
] as const satisfies readonly Choice[];

const SORTS = [
  { label: 'New', value: 'new' },
  { label: 'Oldest', value: 'oldest' },
] as const satisfies readonly Choice[];

/** Public user profile with posts, comments, follow and block controls. */
@Component({
  selector: 'app-user-profile',
  imports: [
    Avatar,
    Badge,
    MatButton,
    ChoiceLinks,
    DatePipe,
    EmptyState,
    ErrorState,
    Icon,
    LoadingState,
    MatCard,
    MentionText,
    Pager,
    PostCard,
    RelativeTime,
    RouterLink,
    Skeleton,
  ],
  host: { class: 'stack' },
  template: `
    @if (notFound()) {
      <h1>User not found</h1>
      <p>This account does not exist or has been deleted.</p>
      <p><a routerLink="/">Go to the home page</a></p>
    } @else if (profile.error(); as error) {
      <h1>Profile</h1>
      <app-error-state [error]="describe(error)" (retry)="profile.reload()" />
    } @else if (profile.hasValue()) {
      @let account = profile.value();
      <section class="profile-header" aria-label="Profile summary" [style.--hue]="hue()">
        <div class="cover"></div>
        <div class="identity">
          <app-avatar [name]="account.username" [src]="avatar()" size="large" />
          <div class="names">
            <h1>{{ account.display_name || account.username }}</h1>
            <p class="handle">
              <span>&#64;{{ account.username }}</span>
              @if (followedBy()) {
                <app-badge tone="accent">Follows you</app-badge>
              }
            </p>
            <p class="joined">
              Joined
              <time [attr.datetime]="account.created_at">{{
                account.created_at | date: 'mediumDate'
              }}</time>
            </p>
          </div>
        </div>
        @if (account.bio; as bio) {
          <p class="bio"><app-mention-text [text]="bio" /></p>
        }
        <dl class="stats">
          <div>
            <dt>Followers</dt>
            <dd>{{ followerCount() }}</dd>
          </div>
          <div>
            <dt>Following</dt>
            <dd>{{ account.following_count }}</dd>
          </div>
        </dl>
        @if (!isOwnProfile()) {
          <div class="actions">
            <button
              [matButton]="isFollowing() ? 'outlined' : 'filled'"
              type="button"
              [attr.aria-pressed]="isFollowing()"
              [disabled]="actionBusy() || isBlocked()"
              (click)="toggleFollow(account.username)"
            >
              @if (!isFollowing()) {
                <app-icon matButtonIcon name="person_add" />
              }
              {{ isFollowing() ? 'Unfollow' : 'Follow' }}
            </button>
            <button
              [matButton]="isBlocked() ? 'outlined' : 'outlined'"
              type="button"
              [attr.aria-pressed]="isBlocked()"
              [disabled]="actionBusy()"
              (click)="toggleBlock(account.username)"
            >
              {{ isBlocked() ? 'Unblock' : 'Block' }}
            </button>
          </div>
          @if (isBlocked()) {
            <p class="blocked">You have blocked &#64;{{ account.username }}. Unblock to follow.</p>
          }
          @if (actionError(); as errorMessage) {
            <p class="error" role="alert">{{ errorMessage }}</p>
          }
        }
      </section>

      <div class="controls">
        <app-choice-links
          label="Show"
          param="tab"
          defaultValue="posts"
          [choices]="tabs"
          [current]="query().tab"
          [reset]="{ page: null }"
        />
        <app-choice-links
          label="Sort"
          param="sort"
          defaultValue="new"
          [choices]="sorts"
          [current]="query().sort"
          [reset]="{ page: null }"
        />
      </div>

      @if (query().tab === 'posts') {
        @if (posts.error(); as error) {
          <app-error-state [error]="describe(error)" (retry)="posts.reload()" />
        } @else if (posts.hasValue()) {
          @let list = posts.value();
          @if (list.items.length === 0) {
            <app-empty-state
              [message]="query().page > 1 ? 'There are no more posts.' : 'No posts yet.'"
            />
          } @else {
            <ol class="items" aria-label="Posts">
              @for (post of list.items; track post.id) {
                <li>
                  <app-post-card [post]="post" />
                </li>
              }
            </ol>
          }
          <app-pager [page]="query().page" [total]="list.total" [size]="pageSize" />
        } @else {
          <app-loading-state label="Loading posts…">
            @for (row of [1, 2, 3]; track row) {
              <app-skeleton [lines]="3" />
            }
          </app-loading-state>
        }
      } @else {
        @if (comments.error(); as error) {
          <app-error-state [error]="describe(error)" (retry)="comments.reload()" />
        } @else if (comments.hasValue()) {
          @let list = comments.value();
          @if (list.items.length === 0) {
            <app-empty-state
              [message]="query().page > 1 ? 'There are no more comments.' : 'No comments yet.'"
            />
          } @else {
            <ol class="items" aria-label="Comments">
              @for (comment of list.items; track comment.id) {
                <li>
                  <mat-card appearance="outlined">
                    <article>
                      <p class="where">
                        <a
                          class="community"
                          [routerLink]="['/communities', comment.community_name]"
                          >{{ comment.community_name }}</a
                        >
                        <span aria-hidden="true"> · </span>
                        <a [routerLink]="['/posts', comment.post_id]">{{ comment.post_title }}</a>
                        <span aria-hidden="true"> · </span>
                        <time
                          [attr.datetime]="comment.created_at"
                          [title]="comment.created_at | date: 'medium'"
                          >{{ comment.created_at | relativeTime }}</time
                        >
                        @if (comment.edited_at; as editedAt) {
                          <span aria-hidden="true"> · </span>
                          <span [title]="'Edited ' + (editedAt | date: 'medium')">edited</span>
                        }
                      </p>
                      <p class="comment-body"><app-mention-text [text]="comment.content" /></p>
                      <p class="comment-votes">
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
          <app-pager [page]="query().page" [total]="list.total" [size]="pageSize" />
        } @else {
          <app-loading-state label="Loading comments…">
            @for (row of [1, 2, 3]; track row) {
              <app-skeleton [lines]="2" />
            }
          </app-loading-state>
        }
      }
    } @else {
      <h1>Profile</h1>
      <app-loading-state label="Loading profile…">
        <app-skeleton [lines]="4" />
      </app-loading-state>
    }
  `,
  styles: `
    :host {
      display: block;
      max-inline-size: 46rem;
      margin-inline: auto;
    }
    .profile-header {
      display: grid;
      gap: var(--space-4);
      overflow: hidden;
      padding: 0 var(--space-4) var(--space-6);
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 28px;
      background: var(--mat-sys-surface);
    }
    .cover {
      block-size: 6.5rem;
      margin-inline: calc(-1 * var(--space-6));
      background: linear-gradient(
        120deg,
        light-dark(oklch(0.82 0.1 var(--hue)), oklch(0.42 0.11 var(--hue))),
        light-dark(oklch(0.72 0.14 calc(var(--hue) + 50)), oklch(0.32 0.1 calc(var(--hue) + 50)))
      );
    }
    .identity {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-4);
      margin-block-start: calc(-1 * var(--space-4));
    }
    .identity app-avatar {
      box-sizing: content-box;
      margin-block-start: -2.5rem;
      border: 4px solid var(--mat-sys-surface);
    }
    .names {
      min-inline-size: 0;
      padding-block-start: var(--space-4);
      overflow-wrap: anywhere;
    }
    .handle {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
    .handle,
    .joined,
    .blocked,
    .where,
    .comment-votes {
      color: var(--mat-sys-on-surface-variant);
    }
    .joined,
    .blocked,
    .where,
    .comment-votes {
      font-size: 0.875rem;
    }
    .bio,
    .comment-body {
      white-space: pre-wrap;
    }
    .stats {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-6);
    }
    .stats div {
      display: flex;
      flex-direction: row-reverse;
      align-items: baseline;
      gap: var(--space-2);
    }
    dt {
      color: var(--mat-sys-on-surface-variant);
    }
    dd {
      font-size: 1.125rem;
      font-variant-numeric: tabular-nums;
      font-weight: 700;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .error {
      color: var(--mat-sys-error);
      font-size: 0.875rem;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: var(--space-2) var(--space-6);
    }
    .items {
      display: grid;
      gap: var(--space-4);
      padding: 0;
      list-style: none;
    }
    article {
      display: grid;
      gap: var(--space-2);
      padding: var(--space-4) var(--space-6);
      overflow-wrap: anywhere;
    }
    .community {
      font-weight: 600;
    }
    .where a {
      color: var(--mat-sys-on-surface);
    }
    @media (min-width: 40rem) {
      .profile-header {
        padding-inline: var(--space-6);
      }
    }
  `,
})
export class UserProfile {
  private readonly api = inject(Api);
  private readonly mediaUrls = inject(MediaUrls);
  private readonly router = inject(Router);
  private readonly session = inject(Session);
  private readonly toasts = inject(Toasts);

  protected readonly describe = describeError;
  protected readonly tabs = TABS;
  protected readonly sorts = SORTS;
  protected readonly pageSize = PAGE_SIZE;

  readonly username = input.required<string>();
  readonly tab = input<string>();
  readonly sort = input<string>();
  readonly page = input<string>();

  protected readonly query = computed(() => {
    const parsedPage = Number(this.page());
    return {
      tab: pick(TABS, this.tab(), 'posts'),
      sort: pick(SORTS, this.sort(), 'new'),
      page:
        Number.isInteger(parsedPage) && parsedPage >= 1 && parsedPage <= 10_000 ? parsedPage : 1,
    };
  });

  protected readonly profile = resource({
    params: () => this.username(),
    loader: ({ params }) => this.api.invoke(usersGetUserProfile, { username: params }),
  });

  protected readonly notFound = computed(() => {
    const error = this.profile.error();
    return !!error && failureOf(error).kind === 'not-found';
  });

  protected readonly isOwnProfile = computed(() => {
    const current = this.session.user();
    if (!current) {
      return false;
    }
    return current.username.toLowerCase() === this.username().toLowerCase();
  });

  private readonly relationKey = computed(() => {
    const user = this.session.user();
    if (!this.session.settled() || !user || this.isOwnProfile() || !this.profile.hasValue()) {
      return undefined;
    }
    return { viewerId: user.id, username: this.profile.value().username };
  });

  private readonly followStatus = resource({
    params: () => this.relationKey(),
    loader: ({ params }) => this.api.invoke(userFollowsStatus, { username: params.username }),
  });

  private readonly blockedLookup = resource({
    params: () => this.relationKey(),
    loader: ({ params }) => this.isUsernameBlocked(params.username),
  });

  private readonly followOverride = linkedSignal<FollowStatusResponse | null, boolean | null>({
    source: () => (this.followStatus.hasValue() ? this.followStatus.value() : null),
    computation: () => null,
  });

  private readonly blockedOverride = linkedSignal<string, boolean | null>({
    source: () => `${this.session.user()?.id ?? ''}:${this.username().toLowerCase()}`,
    computation: () => null,
  });

  private readonly followerDelta = linkedSignal<string, number>({
    source: () => `${this.session.user()?.id ?? ''}:${this.username().toLowerCase()}`,
    computation: () => 0,
  });

  protected readonly actionError = linkedSignal<string, string | null>({
    source: () => `${this.session.user()?.id ?? ''}:${this.username().toLowerCase()}`,
    computation: () => null,
  });

  protected readonly actionBusy = signal(false);

  protected readonly isFollowing = computed(() => {
    const override = this.followOverride();
    if (override !== null) {
      return override;
    }
    return this.followStatus.hasValue() ? this.followStatus.value().following : false;
  });

  protected readonly followedBy = computed(() =>
    this.followStatus.hasValue() ? this.followStatus.value().followed_by : false,
  );

  protected readonly isBlocked = computed(() => {
    const override = this.blockedOverride();
    if (override !== null) {
      return override;
    }
    return this.blockedLookup.hasValue() ? this.blockedLookup.value() : false;
  });

  protected readonly followerCount = computed(() => {
    if (!this.profile.hasValue()) {
      return 0;
    }
    return Math.max(0, this.profile.value().follower_count + this.followerDelta());
  });

  protected readonly hue = computed(() => hueOf(this.username()));
  protected readonly avatar = computed(() => {
    const avatar = this.profile.hasValue() ? this.profile.value().avatar : null;
    return avatar ? this.mediaUrls.of(avatar) : null;
  });

  protected readonly posts = resource({
    params: () =>
      this.profile.hasValue() && this.query().tab === 'posts'
        ? {
            username: this.profile.value().username,
            sort: this.query().sort,
            page: this.query().page,
            viewerId: this.session.user()?.id ?? null,
          }
        : undefined,
    loader: ({ params }) =>
      this.api.invoke(usersListUserPosts, {
        username: params.username,
        sort: params.sort,
        page: params.page,
        limit: PAGE_SIZE,
      }),
  });

  protected readonly comments = resource({
    params: () =>
      this.profile.hasValue() && this.query().tab === 'comments'
        ? {
            username: this.profile.value().username,
            sort: this.query().sort,
            page: this.query().page,
            viewerId: this.session.user()?.id ?? null,
          }
        : undefined,
    loader: ({ params }) =>
      this.api.invoke(usersListUserComments, {
        username: params.username,
        sort: params.sort,
        page: params.page,
        limit: PAGE_SIZE,
      }),
  });

  constructor() {
    restoreScroll(() => this.profile.hasValue());
    describePage(() => {
      if (this.notFound()) {
        return { title: 'User not found' };
      }
      if (this.profile.hasValue()) {
        const account = this.profile.value();
        return {
          title: account.display_name
            ? `${account.display_name} (@${account.username})`
            : `@${account.username}`,
        };
      }
      return {};
    });
  }

  protected async toggleFollow(username: string): Promise<void> {
    this.actionError.set(null);
    await this.session.restored();
    if (!this.session.user()) {
      void this.router.navigateByUrl(loginUrl(this.router, this.router.url));
      return;
    }
    const wasFollowing = this.isFollowing();
    this.actionBusy.set(true);
    try {
      if (wasFollowing) {
        await this.api.invoke(userFollowsUnfollow, { username });
        this.followOverride.set(false);
        this.followerDelta.update((delta) => delta - 1);
        this.toasts.show(`Unfollowed @${username}.`);
      } else {
        await this.api.invoke(userFollowsFollow, { username });
        this.followOverride.set(true);
        this.followerDelta.update((delta) => delta + 1);
        this.toasts.show(`Following @${username}.`);
      }
    } catch (error) {
      this.actionError.set(describeError(error).message);
    } finally {
      this.actionBusy.set(false);
    }
  }

  protected async toggleBlock(username: string): Promise<void> {
    this.actionError.set(null);
    await this.session.restored();
    if (!this.session.user()) {
      void this.router.navigateByUrl(loginUrl(this.router, this.router.url));
      return;
    }
    const wasBlocked = this.isBlocked();
    this.actionBusy.set(true);
    try {
      if (wasBlocked) {
        await this.api.invoke(userBlocksUnblock, { username });
        this.blockedOverride.set(false);
        this.toasts.show(`Unblocked @${username}.`);
      } else {
        await this.api.invoke(userBlocksBlock, { username });
        this.blockedOverride.set(true);
        this.followOverride.set(false);
        this.toasts.show(`Blocked @${username}.`);
      }
      this.followerDelta.set(0);
      this.profile.reload();
      this.followStatus.reload();
      if (this.query().tab === 'posts') {
        this.posts.reload();
      } else {
        this.comments.reload();
      }
    } catch (error) {
      this.actionError.set(describeError(error).message);
    } finally {
      this.actionBusy.set(false);
    }
  }

  private async isUsernameBlocked(targetUsername: string): Promise<boolean> {
    const target = targetUsername.toLowerCase();
    for (let page = 1; ; page++) {
      const { items, total } = await this.api.invoke(userBlocksList, {
        page,
        limit: BLOCKED_PAGE_SIZE,
      });
      if (items.some(({ username }) => username.toLowerCase() === target)) {
        return true;
      }
      if (items.length === 0 || page * BLOCKED_PAGE_SIZE >= total) {
        return false;
      }
    }
  }
}
