import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, model, resource } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { Api } from '../../core/api/generated/api';
import { postViewsPostRevisions } from '../../core/api/generated/fn/posts/post-views-post-revisions';
import { Session } from '../../core/auth/session';
import { describeError } from '../../core/errors/describe-error';
import { MentionText } from '../../shared/content/mention-text';
import { EmptyState } from '../../shared/states/empty-state';
import { ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Badge } from '../../shared/ui/badge';
import { Dialog } from '../../shared/ui/dialog';
import { Skeleton } from '../../shared/ui/skeleton';
import { isSafeHttpUrl, PostType } from './post-validation';

const PAGE_SIZE = 10;

/** Paginated revision history for an edited post, loaded only when opened. */
@Component({
  selector: 'app-post-revisions',
  imports: [
    Badge,
    DatePipe,
    Dialog,
    EmptyState,
    ErrorState,
    LoadingState,
    MatButton,
    MentionText,
    Skeleton,
  ],
  template: `
    <app-dialog heading="Revision history" [(open)]="open">
      @if (revisions.error(); as error) {
        <app-error-state [error]="describe(error)" (retry)="revisions.reload()" />
      } @else if (revisions.hasValue()) {
        @let history = revisions.value();
        @if (!history.complete) {
          <p class="notice">
            Earlier edits made before revision history was recorded are not available.
          </p>
        }
        <article class="version">
          <div class="meta">
            <app-badge tone="accent">Current</app-badge>
            <time [attr.datetime]="history.current.version_at">{{
              history.current.version_at | date: 'medium'
            }}</time>
          </div>
          @if (history.current.title; as title) {
            <h3>{{ title }}</h3>
          }
          @if (history.current.content; as content) {
            @if (safeLink(content); as url) {
              <p>
                <a rel="nofollow ugc noopener noreferrer" [href]="url">{{ content }}</a>
              </p>
            } @else {
              <p class="text"><app-mention-text [text]="content" /></p>
            }
          } @else {
            <p class="muted">No text.</p>
          }
        </article>

        @if (history.items.length === 0) {
          <app-empty-state message="No earlier revisions are stored." />
        } @else {
          <ol class="versions" aria-label="Earlier revisions">
            @for (item of history.items; track item.replaced_at + '-' + item.version_at) {
              <li class="version">
                <div class="meta">
                  <span>
                    Written
                    <time [attr.datetime]="item.version_at">{{
                      item.version_at | date: 'medium'
                    }}</time>
                    · replaced
                    <time [attr.datetime]="item.replaced_at">{{
                      item.replaced_at | date: 'medium'
                    }}</time>
                  </span>
                </div>
                @if (item.title; as title) {
                  <h3>{{ title }}</h3>
                }
                @if (item.content; as content) {
                  @if (safeLink(content); as url) {
                    <p>
                      <a rel="nofollow ugc noopener noreferrer" [href]="url">{{ content }}</a>
                    </p>
                  } @else {
                    <p class="text"><app-mention-text [text]="content" /></p>
                  }
                } @else {
                  <p class="muted">No text.</p>
                }
              </li>
            }
          </ol>
        }

        @if (totalPages() > 1) {
          <div class="pager">
            <button matButton="outlined" type="button" [disabled]="page() <= 1" (click)="prev()">
              Previous
            </button>
            <span class="muted">Page {{ page() }} of {{ totalPages() }}</span>
            <button
              matButton="outlined"
              type="button"
              [disabled]="page() >= totalPages()"
              (click)="next()"
            >
              Next
            </button>
          </div>
        }
      } @else {
        <app-loading-state label="Loading revision history…">
          <app-skeleton [lines]="4" />
        </app-loading-state>
      }
      <button dialogAction matButton type="button" (click)="open.set(false)">Close</button>
    </app-dialog>
  `,
  styles: `
    .versions {
      display: grid;
      gap: var(--space-3);
      padding: 0;
      list-style: none;
    }
    .version {
      display: grid;
      gap: var(--space-2);
      padding: var(--space-3);
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      overflow-wrap: anywhere;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    .text {
      white-space: pre-wrap;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    .pager {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }
  `,
})
export class PostRevisions {
  private readonly api = inject(Api);
  private readonly session = inject(Session);
  protected readonly describe = describeError;

  readonly postId = input.required<string>();
  readonly postType = input.required<PostType>();
  readonly hasMedia = input(false);
  readonly editedAt = input<string | null>(null);
  readonly open = model(false);

  protected readonly page = linkedSignal({
    source: () => `${this.postId()}:${this.editedAt() ?? ''}`,
    computation: () => 1,
  });

  protected readonly revisions = resource({
    params: () =>
      this.open()
        ? {
            id: this.postId(),
            page: this.page(),
            editedAt: this.editedAt(),
            user: this.session.user()?.id ?? null,
          }
        : undefined,
    loader: ({ params }) =>
      this.api.invoke(postViewsPostRevisions, {
        id: params.id,
        page: params.page,
        limit: PAGE_SIZE,
      }),
  });

  protected readonly totalPages = computed(() =>
    this.revisions.hasValue()
      ? Math.max(1, Math.ceil(this.revisions.value().total / PAGE_SIZE))
      : 1,
  );

  protected safeLink(content: string): string | null {
    const isUrlPost =
      this.postType() === 'link' || (this.postType() === 'media' && !this.hasMedia());
    return isUrlPost ? isSafeHttpUrl(content) : null;
  }

  protected prev(): void {
    this.page.update((current) => Math.max(1, current - 1));
  }

  protected next(): void {
    this.page.update((current) => Math.min(this.totalPages(), current + 1));
  }
}
