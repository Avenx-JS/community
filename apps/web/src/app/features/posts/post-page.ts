import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  resource,
  viewChild,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatCard } from '@angular/material/card';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { postsFindOne } from '../../core/api/generated/fn/posts/posts-find-one';
import { MediaUrls } from '../../core/api/media-urls';
import { Session } from '../../core/auth/session';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { restoreScroll } from '../../core/navigation/restore-scroll';
import { describePage } from '../../core/rendering/page-meta';
import { VoteButtons } from '../../core/votes/vote-buttons';
import { Byline } from '../../shared/content/byline';
import { MentionText } from '../../shared/content/mention-text';
import { isCovered, PostLabels } from '../../shared/content/post-labels';
import { ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Avatar } from '../../shared/ui/avatar';
import { Icon } from '../../shared/ui/icon';
import { Skeleton } from '../../shared/ui/skeleton';
import { Comments } from './comments';

/** One post under its own address, with its discussion. */
@Component({
  selector: 'app-post-page',
  imports: [
    MatButton,
    Avatar,
    Byline,
    Comments,
    ErrorState,
    Icon,
    LoadingState,
    MatCard,
    MentionText,
    PostLabels,
    RouterLink,
    Skeleton,
    VoteButtons,
  ],
  template: `
    <mat-card class="stack" appearance="outlined">
      @if (post.hasValue()) {
        @let post = this.post.value();
        <div class="where">
          <app-avatar shape="square" [name]="post.community_name" />
          <p>
            <a class="community" [routerLink]="['/communities', post.community_name]">{{
              post.community_name
            }}</a>
            <app-byline
              [author]="post.author_username"
              [createdAt]="post.created_at"
              [editedAt]="post.edited_at"
            />
          </p>
        </div>
      }
      <h1>{{ heading() }}</h1>
      @if (notFound()) {
        <p>This post does not exist, was removed, or is only for members of its community.</p>
        <p><a routerLink="/">Go to the home page</a></p>
      } @else if (post.error(); as error) {
        <app-error-state [error]="describe(error)" (retry)="post.reload()" />
      } @else if (post.hasValue()) {
        @let post = this.post.value();
        <article class="stack" aria-label="Post">
          <app-post-labels [post]="post" />
          @if (post.removed) {
            <p class="notice">
              A moderator removed this post. Only moderators see it.
              @if (post.removal_reason; as reason) {
                Reason: {{ reason }}
              }
            </p>
          }
          @if (covered()) {
            <div class="cover">
              <app-icon name="visibility_off" />
              <p>
                {{
                  post.nsfw || post.community_nsfw
                    ? 'This post is marked as not safe for work.'
                    : 'This post contains spoilers.'
                }}
              </p>
              <button matButton="outlined" type="button" (click)="reveal()">Show the post</button>
            </div>
          } @else {
            <div #body class="body" tabindex="-1">
              @if (post.media; as media) {
                @if (media.kind === 'image') {
                  <img
                    alt="Image of the post"
                    [src]="mediaUrls.of(media)"
                    [attr.width]="media.width"
                    [attr.height]="media.height"
                  />
                } @else {
                  <video controls preload="metadata" [src]="mediaUrls.of(media)">
                    Your browser cannot play this video.
                  </video>
                }
              }
              @if (post.content; as content) {
                @if (link(); as link) {
                  <p>
                    <a rel="nofollow ugc noopener noreferrer" [href]="link">{{ content }}</a>
                  </p>
                } @else {
                  <p class="text"><app-mention-text [text]="content" /></p>
                }
              }
            </div>
          }
          <app-vote-buttons
            target="post"
            label="Vote on the post"
            [item]="post"
            [disabled]="!!post.removed"
          />
        </article>
      } @else {
        <app-loading-state label="Loading the post…">
          <app-skeleton [lines]="5" />
        </app-loading-state>
      }
    </mat-card>
    @if (post.hasValue()) {
      <app-comments [post]="post.value()" [returnUrl]="router.url" />
    }
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
      max-inline-size: 46rem;
      margin-inline: auto;
    }
    mat-card {
      padding: var(--space-4);
    }
    .where {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      line-height: 1.35;
    }
    .community {
      display: block;
      inline-size: fit-content;
      color: var(--mat-sys-on-surface);
      font-weight: 650;
      text-decoration: none;
    }
    .community:hover {
      text-decoration: underline;
    }
    .cover {
      display: grid;
      justify-items: center;
      gap: var(--space-3);
      padding: var(--space-8) var(--space-4);
      border-radius: 20px;
      background: var(--mat-sys-surface-container);
      text-align: center;
    }
    .cover app-icon {
      font-size: 1.5rem;
    }
    .body {
      display: grid;
      gap: var(--space-4);
      font-size: 1.0625rem;
    }
    .text {
      white-space: pre-wrap;
    }
    img,
    video {
      inline-size: 100%;
      block-size: auto;
      border-radius: 20px;
      background: var(--mat-sys-surface-container);
    }
    a {
      overflow-wrap: anywhere;
    }
    @media (min-width: 40rem) {
      mat-card {
        padding: var(--space-6);
      }
    }
  `,
})
export class PostPage {
  private readonly api = inject(Api);
  private readonly injector = inject(Injector);
  private readonly session = inject(Session);
  protected readonly router = inject(Router);
  protected readonly mediaUrls = inject(MediaUrls);
  protected readonly describe = describeError;

  /** From the route. */
  readonly id = input.required<string>();

  // Loads again when someone else signs in: they may see more, or less.
  protected readonly post = resource({
    params: () =>
      this.session.settled() ? { id: this.id(), user: this.session.user()?.id ?? null } : undefined,
    loader: ({ params }) => this.api.invoke(postsFindOne, { id: params.id }),
  });

  protected readonly notFound = computed(() => {
    const error = this.post.error();
    return !!error && failureOf(error).kind === 'not-found';
  });

  protected readonly heading = computed(() => {
    if (this.notFound()) {
      return 'Post not found';
    }
    return this.post.hasValue() ? this.post.value().title : 'Post';
  });

  /** Until the reader asks for it; another post asks again. */
  private readonly revealed = linkedSignal({ source: this.id, computation: () => false });
  protected readonly covered = computed(
    () => this.post.hasValue() && isCovered(this.post.value()) && !this.revealed(),
  );

  /** The address of a link post, if it is one the browser may open. */
  protected readonly link = computed(() => {
    const post = this.post.hasValue() ? this.post.value() : null;
    const url = post && post.type !== 'text' && !post.media ? post.content : null;
    return url && /^https?:\/\//i.test(url) ? url : null;
  });

  private readonly body = viewChild<ElementRef<HTMLElement>>('body');

  constructor() {
    restoreScroll(() => this.post.hasValue());
    // Not indexed: posts are not rendered on the server yet.
    describePage(() => {
      if (this.post.hasValue()) {
        return { title: this.post.value().title };
      }
      return this.notFound() ? { title: 'Post not found' } : {};
    });
  }

  protected reveal(): void {
    this.revealed.set(true);
    // The button is gone; the post takes the focus instead.
    afterNextRender(() => this.body()?.nativeElement.focus(), { injector: this.injector });
  }
}
