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
import { Button } from '../../shared/ui/button';
import { Skeleton } from '../../shared/ui/skeleton';
import { Comments } from './comments';

/** One post under its own address, with its discussion. */
@Component({
  selector: 'app-post-page',
  imports: [
    Button,
    Byline,
    Comments,
    ErrorState,
    LoadingState,
    MentionText,
    PostLabels,
    RouterLink,
    Skeleton,
    VoteButtons,
  ],
  template: `
    <h1>{{ heading() }}</h1>
    @if (notFound()) {
      <p>This post does not exist, was removed, or is only for members of its community.</p>
      <p><a routerLink="/">Go to the home page</a></p>
    } @else if (post.error(); as error) {
      <app-error-state [error]="describe(error)" (retry)="post.reload()" />
    } @else if (post.hasValue()) {
      @let post = this.post.value();
      <article class="stack" aria-label="Post">
        <p class="where">
          <a class="community" [routerLink]="['/communities', post.community_name]">{{
            post.community_name
          }}</a>
          <span aria-hidden="true"> · </span>
          <app-byline
            [author]="post.author_username"
            [createdAt]="post.created_at"
            [editedAt]="post.edited_at"
          />
        </p>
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
            <p>
              {{
                post.nsfw || post.community_nsfw
                  ? 'This post is marked as not safe for work.'
                  : 'This post contains spoilers.'
              }}
            </p>
            <button appButton type="button" (click)="reveal()">Show the post</button>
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
      <app-comments [post]="post" [returnUrl]="router.url" />
    } @else {
      <app-loading-state label="Loading the post…">
        <app-skeleton [lines]="5" />
      </app-loading-state>
    }
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
      max-inline-size: 48rem;
      margin-inline: auto;
    }
    .where {
      color: var(--color-muted);
      font-size: var(--text-sm);
    }
    .community {
      color: inherit;
      font-weight: var(--weight-medium);
    }
    .notice {
      padding: var(--space-3) var(--space-4);
      border-radius: var(--radius-sm);
      background: var(--color-warning-soft);
      color: var(--color-warning);
    }
    .cover {
      display: grid;
      justify-items: start;
      gap: var(--space-3);
      padding: var(--space-6) var(--space-4);
      border: 1px dashed var(--color-control);
      border-radius: var(--radius-md);
    }
    .body {
      display: grid;
      gap: var(--space-4);
    }
    .text {
      white-space: pre-wrap;
    }
    img,
    video {
      max-inline-size: 100%;
      block-size: auto;
      border-radius: var(--radius-md);
    }
    a {
      overflow-wrap: anywhere;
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
