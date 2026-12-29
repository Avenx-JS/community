import {
  afterNextRender,
  Component,
  DOCUMENT,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { CommentResponse } from '../../core/api/generated/models';
import { loginUrl } from '../../core/auth/guards';
import { Session } from '../../core/auth/session';
import { Toasts } from '../../core/toasts/toasts';
import { VoteButtons } from '../../core/votes/vote-buttons';
import { Byline } from '../../shared/content/byline';
import { MentionText } from '../../shared/content/mention-text';
import { ErrorState } from '../../shared/states/error-state';
import { Button } from '../../shared/ui/button';
import { CommentForm } from './comment-form';
import { Branch, isTombstone, ThreadComment, ThreadNode } from './thread';

// Deeper replies are not indented any further, so that they keep their width.
const MAX_INDENT = 5;

/** The comments of a branch, each with its replies below it. */
@Component({
  selector: 'app-comment-list',
  imports: [Button, Byline, CommentForm, CommentList, ErrorState, MentionText, VoteButtons],
  template: `
    <ul>
      @for (node of branch().nodes(); track node.comment.id) {
        @let comment = node.comment;
        <li>
          <article [id]="'comment-' + comment.id" tabindex="-1">
            @if (isTombstone(comment)) {
              <p class="removed">Removed by a moderator.</p>
            } @else {
              <app-byline
                [author]="comment.author_username"
                [createdAt]="comment.created_at"
                [editedAt]="comment.edited_at"
              />
              @if ('removed' in comment && comment.removed) {
                <p class="notice">Removed by a moderator. Only moderators see it.</p>
              }
              <p class="content"><app-mention-text [text]="comment.content" /></p>
              <div class="actions">
                <app-vote-buttons
                  target="comment"
                  [item]="comment"
                  [label]="
                    'Vote on the comment by ' + (comment.author_username ?? 'a deleted user')
                  "
                  [disabled]="'removed' in comment && !!comment.removed"
                />
                @if (
                  !closed() && !comment.locked_at && !('removed' in comment && comment.removed)
                ) {
                  <button
                    appButton
                    variant="quiet"
                    type="button"
                    [attr.aria-expanded]="replyingTo() === comment.id"
                    (click)="toggleReply(comment.id)"
                  >
                    Reply
                  </button>
                }
              </div>
              @if (comment.locked_at) {
                <p class="notice">Locked: no new replies.</p>
              }
              @if (replyingTo() === comment.id) {
                <app-comment-form
                  #form
                  cancellable
                  [postId]="postId()"
                  [parentId]="comment.id"
                  [fieldId]="'reply-' + comment.id"
                  [label]="'Reply to ' + (comment.author_username ?? 'a deleted user')"
                  (cancelled)="closeReply(comment.id)"
                  (published)="replied(node, $event)"
                />
              }
            }
          </article>
          @if (node.replies.nodes().length > 0 || node.replies.remaining() > 0) {
            <app-comment-list
              class="replies"
              [class.indented]="depth() < maxIndent"
              [branch]="node.replies"
              [postId]="postId()"
              [closed]="closed() || isLocked(comment)"
              [depth]="depth() + 1"
            />
          }
        </li>
      }
    </ul>
    @if (branch().remaining() > 0) {
      <button appButton variant="quiet" type="button" (click)="branch().loadMore()">
        {{
          branch().busy()
            ? 'Loading…'
            : depth() === 0
              ? 'More comments (' + branch().remaining() + ')'
              : 'More replies (' + branch().remaining() + ')'
        }}
      </button>
    }
    @if (branch().error(); as error) {
      <app-error-state [error]="error" (retry)="branch().loadMore()" />
    }
  `,
  styles: `
    :host {
      display: block;
    }
    ul {
      display: grid;
      gap: var(--space-4);
      padding: 0;
      list-style: none;
    }
    :host(.replies) {
      margin-block-start: var(--space-3);
    }
    :host(.indented) {
      padding-inline-start: var(--space-3);
      border-inline-start: 2px solid var(--color-border);
    }
    article {
      display: grid;
      gap: var(--space-1);
    }
    .content {
      white-space: pre-wrap;
    }
    .removed,
    .notice {
      color: var(--color-muted);
      font-size: var(--text-sm);
      font-style: italic;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: start;
      gap: var(--space-2);
    }
    app-comment-form {
      margin-block-start: var(--space-2);
    }
  `,
})
export class CommentList {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly session = inject(Session);
  private readonly toasts = inject(Toasts);

  readonly branch = input.required<Branch>();
  readonly postId = input.required<string>();
  /** No replies here: the post or a comment above is locked or removed. */
  readonly closed = input(false);
  readonly depth = input(0);

  protected readonly maxIndent = MAX_INDENT;
  protected readonly isTombstone = isTombstone;
  protected isLocked(comment: ThreadComment): boolean {
    return !isTombstone(comment) && comment.locked_at !== null;
  }
  protected readonly replyingTo = signal<string | null>(null);

  protected async toggleReply(id: string): Promise<void> {
    await this.session.restored();
    if (!this.session.user()) {
      void this.router.navigateByUrl(loginUrl(this.router, this.router.url));
      return;
    }
    if (this.replyingTo() === id) {
      this.closeReply(id);
      return;
    }
    this.replyingTo.set(id);
    afterNextRender(() => this.host.nativeElement.querySelector('textarea')?.focus(), {
      injector: this.injector,
    });
  }

  protected closeReply(id: string): void {
    this.replyingTo.set(null);
    this.focusComment(id);
  }

  protected replied(node: ThreadNode, reply: CommentResponse): void {
    node.replies.add(reply);
    this.replyingTo.set(null);
    this.toasts.show('Your reply is published.');
    this.focusComment(reply.id);
  }

  private focusComment(id: string): void {
    afterNextRender(() => this.document.getElementById(`comment-${id}`)?.focus(), {
      injector: this.injector,
    });
  }
}
