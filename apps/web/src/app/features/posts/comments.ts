import {
  afterNextRender,
  Component,
  computed,
  DOCUMENT,
  effect,
  inject,
  Injector,
  input,
  resource,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CommentResponse, PostResponse } from '../../core/api/generated/models';
import { RETURN_URL } from '../../core/auth/return-url';
import { Session } from '../../core/auth/session';
import { describeError } from '../../core/errors/describe-error';
import { Toasts } from '../../core/toasts/toasts';
import { EmptyState } from '../../shared/states/empty-state';
import { ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Button } from '../../shared/ui/button';
import { Skeleton } from '../../shared/ui/skeleton';
import { CommentForm } from './comment-form';
import { CommentList } from './comment-list';
import { Branch, Threads } from './thread';

/** The discussion below a post, and the form to join it. */
@Component({
  selector: 'app-comments',
  imports: [
    Button,
    CommentForm,
    CommentList,
    EmptyState,
    ErrorState,
    LoadingState,
    RouterLink,
    Skeleton,
  ],
  template: `
    <section class="stack" aria-labelledby="comments-heading">
      <h2 id="comments-heading">Comments</h2>
      @if (closedBecause(); as reason) {
        <p class="notice">{{ reason }}</p>
      } @else if (session.user()) {
        <app-comment-form [postId]="post().id" (published)="published($event)" />
      } @else if (session.settled()) {
        <p>
          <a appButton [routerLink]="['/auth/login']" [queryParams]="returnQuery()"
            >Sign in to comment</a
          >
        </p>
      }

      @if (thread.error(); as error) {
        <app-error-state [error]="describe(error)" (retry)="thread.reload()" />
      } @else if (thread.hasValue()) {
        @let root = thread.value();
        @if (root.nodes().length === 0 && root.remaining() === 0) {
          <app-empty-state message="No comments yet." />
        } @else {
          <app-comment-list [branch]="root" [postId]="post().id" [closed]="!!closedBecause()" />
        }
      } @else {
        <app-loading-state label="Loading comments…">
          <app-skeleton [lines]="2" />
          <app-skeleton [lines]="2" />
        </app-loading-state>
      }
    </section>
  `,
  styles: `
    section {
      margin-block-start: var(--space-4);
      padding-block-start: var(--space-6);
      border-block-start: 1px solid var(--color-border);
    }
    .notice {
      color: var(--color-muted);
      font-style: italic;
    }
  `,
})
export class Comments {
  private readonly threads = inject(Threads);
  private readonly toasts = inject(Toasts);
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  protected readonly session = inject(Session);
  protected readonly describe = describeError;

  private readonly fragment = toSignal(this.route.fragment, {
    initialValue: this.route.snapshot.fragment,
  });
  private focusedFragment: string | null = null;

  readonly post = input.required<PostResponse>();
  /** The page to return to after signing in. */
  readonly returnUrl = input.required<string>();

  protected readonly thread = resource({
    params: () => ({ id: this.post().id }),
    loader: ({ params }) => this.threads.load(params.id),
  });

  protected readonly closedBecause = computed(() => {
    const post = this.post();
    if (post.removed) {
      return 'This post was removed, so it takes no comments.';
    }
    return post.locked_at ? 'This post is locked: no new comments.' : null;
  });

  protected readonly returnQuery = computed(() => ({ [RETURN_URL]: this.returnUrl() }));

  constructor() {
    effect(() => {
      const target = this.fragment();
      const loaded = this.thread.hasValue();
      if (!loaded || !target || !/^comment-[A-Za-z0-9_-]+$/.test(target)) {
        return;
      }
      if (this.focusedFragment === target) {
        return;
      }
      untracked(() => {
        this.focusedFragment = target;
        afterNextRender(
          () => {
            const element = this.document.getElementById(target);
            element?.scrollIntoView?.({ block: 'center' });
            element?.focus({ preventScroll: true });
          },
          { injector: this.injector },
        );
      });
    });
  }

  protected published(comment: CommentResponse): void {
    const root: Branch | undefined = this.thread.value();
    root?.add(comment);
    this.toasts.show('Your comment is published.');
    afterNextRender(() => this.document.getElementById(`comment-${comment.id}`)?.focus(), {
      injector: this.injector,
    });
  }
}
