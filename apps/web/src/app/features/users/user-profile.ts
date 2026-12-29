import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, resource, signal } from '@angular/core';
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
import { FollowStatusResponse, PostResponse } from '../../core/api/generated/models';
import { MediaUrls } from '../../core/api/media-urls';
import { loginUrl } from '../../core/auth/guards';
import { Session } from '../../core/auth/session';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { restoreScroll } from '../../core/navigation/restore-scroll';
import { describePage } from '../../core/rendering/page-meta';
import { Toasts } from '../../core/toasts/toasts';
import { VoteButtons } from '../../core/votes/vote-buttons';
import { Byline } from '../../shared/content/byline';
import { MentionText } from '../../shared/content/mention-text';
import { isCovered, PostLabels } from '../../shared/content/post-labels';
import { EmptyState } from '../../shared/states/empty-state';
import { ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Avatar } from '../../shared/ui/avatar';
import { Badge } from '../../shared/ui/badge';
import { Button } from '../../shared/ui/button';
import { Choice, ChoiceLinks, pick } from '../../shared/ui/choice-links';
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

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Public user profile with posts, comments, follow and block controls. */
@Component({
  selector: 'app-user-profile',
  imports: [
    Avatar,
    Badge,
    Button,
    Byline,
    ChoiceLinks,
    DatePipe,
    EmptyState,
    ErrorState,
    LoadingState,
    MentionText,
    Pager,
    PostLabels,
    RouterLink,
    Skeleton,
    VoteButtons,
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
      <section class="profile-header" aria-label="Profile summary">
        <div class="identity">
          <app-avatar [name]="account.username" [src]="avatar()" size="large" />
          <div class="names">
            <h1>{{ account.display_name || account.username }}</h1>
            <p class="handle">
              <span>&#64;{{ account.username }}</span>
              @if (followedBy()) {
                <app-badge>Follows you</app-badge>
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
              appButton
              type="button"
              [variant]="isFollowing() ? 'quiet' : 'primary'"
              [attr.aria-pressed]="isFollowing()"
              [disabled]="actionBusy() || isBlocked()"
              (click)="toggleFollow(account.username)"
            >
              {{ isFollowing() ? 'Unfollow' : 'Follow' }}
            </button>
            <button
              appButton
              type="button"
              [variant]="isBlocked() ? 'quiet' : 'secondary'"
              [attr.aria-pressed]="isBlocked()"
              [disabled]="actionBusy()"
              (click)="toggleBlock(account.username)"
            >
              {{ isBlocked() ? 'Unblock' : 'Block' }}
            </button>
          </div>
          @if (isBlocked()) {
            <p class="notice">You have blocked &#64;{{ account.username }}. Unblock to follow.</p>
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
                  <article class="card" [attr.aria-labelledby]="'user-post-' + post.id">
                    <p class="where">
                      <a class="community" [routerLink]="['/communities', post.community_name]">{{
                        post.community_name
                      }}</a>
                      <span aria-hidden="true"> · </span>
                      <app-byline [author]="post.author_username" [createdAt]="post.created_at" />
                    </p>
                    <h2 [id]="'user-post-' + post.id">
                      <a [routerLink]="['/posts', post.id]">{{ post.title }}</a>
                    </h2>
                    <app-post-labels [post]="post" />
                    @if (excerptOf(post); as excerpt) {
                      <p class="excerpt">
                        @if (isLinkPost(post)) {
                          {{ excerpt }}
                        } @else {
                          <app-mention-text [text]="excerpt" />
                        }
                      </p>
                    }
                    <app-vote-buttons
                      target="post"
                      [item]="post"
                      [label]="'Vote on ' + post.title"
                    />
                  </article>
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
                  <article class="card">
                    <p class="where">
                      <a
                        class="community"
                        [routerLink]="['/communities', comment.community_name]"
                        >{{ comment.community_name }}</a
                      >
                      <span aria-hidden="true"> · </span>
                      <a [routerLink]="['/posts', comment.post_id]">{{ comment.post_title }}</a>
                      <span aria-hidden="true"> · </span>
                      <time [attr.datetime]="comment.created_at">{{
                        comment.created_at | date: 'medium'
                      }}</time>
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
      max-inline-size: 48rem;
      margin-inline: auto;
    }
    .profile-header {
      display: grid;
      gap: var(--space-4);
      padding: var(--space-4);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-md);
      background: var(--color-surface);
    }
    .identity {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-4);
    }
    .names {
      display: grid;
      gap: var(--space-1);
    }
    .handle {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      color: var(--color-muted);
    }
    .joined,
    .notice,
    .comment-votes {
      color: var(--color-muted);
      font-size: var(--text-sm);
    }
    .bio,
    .comment-body {
      white-space: pre-wrap;
    }
    .stats {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-6);
      margin: 0;
    }
    .stats div {
      display: flex;
      align-items: baseline;
      gap: var(--space-2);
    }
    dt {
      color: var(--color-muted);
      font-size: var(--text-sm);
    }
    dd {
      margin: 0;
      font-weight: var(--weight-bold);
      font-variant-numeric: tabular-nums;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .error {
      color: var(--color-danger);
      font-size: var(--text-sm);
    }
    .controls {
      display: grid;
      gap: var(--space-2);
    }
    .items {
      display: grid;
      gap: var(--space-4);
      padding: 0;
      list-style: none;
    }
    .card {
      display: grid;
      gap: var(--space-2);
      padding: var(--space-4);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-md);
      background: var(--color-surface);
    }
    .where {
      color: var(--color-muted);
      font-size: var(--text-sm);
    }
    .community {
      font-weight: var(--weight-medium);
    }
    h2 {
      font-size: var(--text-lg);
    }
    h2 a {
      color: var(--color-text);
      text-decoration: none;
    }
    h2 a:hover {
      text-decoration: underline;
    }
    .excerpt {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      white-space: pre-line;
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

  protected isLinkPost(post: PostResponse): boolean {
    return post.type === 'link' || (post.type === 'media' && !post.media);
  }

  protected excerptOf(post: PostResponse): string | null {
    if (isCovered(post) || !post.content) {
      return null;
    }
    return this.isLinkPost(post) ? `Link to ${hostOf(post.content)}` : post.content;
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
