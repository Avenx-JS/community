import {
  booleanAttribute,
  Component,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { Api } from '../../core/api/generated/api';
import { postsAddComment } from '../../core/api/generated/fn/posts/posts-add-comment';
import { CommentResponse } from '../../core/api/generated/models';
import { describeError } from '../../core/errors/describe-error';
import { RulesConsent } from '../../core/rules/rules-consent';
import { TextField } from '../../shared/forms/text-field';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';

// The rule of the API (CreateCommentDto).
const MAX_LENGTH = 16_383;

/** Writes a comment on a post, or a reply to a comment. */
@Component({
  selector: 'app-comment-form',
  imports: [MatButton, ErrorState, TextField],
  template: `
    <form class="stack" method="post" novalidate (submit)="$event.preventDefault(); publish()">
      <app-text-field
        autocomplete="off"
        [fieldId]="fieldId()"
        [label]="label()"
        [rows]="4"
        [control]="content"
        [error]="fieldError()"
      />
      @if (error(); as error) {
        <app-error-state [error]="error" [retryable]="false" />
      }
      <div class="actions">
        <button matButton="filled" type="submit">
          {{ busy() ? 'Publishing…' : 'Publish' }}
        </button>
        @if (cancellable()) {
          <button matButton type="button" (click)="cancelled.emit()">Cancel</button>
        }
      </div>
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
  `,
})
export class CommentForm {
  private readonly api = inject(Api);
  private readonly rules = inject(RulesConsent);

  readonly postId = input.required<string>();
  /** The comment to reply to; none for a comment on the post. */
  readonly parentId = input<string>();
  readonly label = input('Your comment');
  readonly fieldId = input('comment');
  readonly cancellable = input(false, { transform: booleanAttribute });
  readonly published = output<CommentResponse>();
  readonly cancelled = output();

  protected readonly content = new FormControl('', { nonNullable: true });
  protected readonly busy = signal(false);
  protected readonly fieldError = signal<string | null>(null);
  protected readonly error = signal<ErrorDescription | null>(null);
  private readonly field = viewChild.required(TextField);

  focus(): void {
    this.field().focus();
  }

  protected async publish(): Promise<void> {
    if (this.busy()) {
      return;
    }
    const content = this.content.value.trim();
    this.error.set(null);
    this.fieldError.set(
      !content
        ? 'Write something first.'
        : content.length > MAX_LENGTH
          ? `Use at most ${MAX_LENGTH.toLocaleString('en')} characters.`
          : null,
    );
    if (this.fieldError()) {
      this.field().focus();
      return;
    }
    this.busy.set(true);
    try {
      const parentId = this.parentId();
      const params = {
        postId: this.postId(),
        body: { content, ...(parentId ? { parent_id: parentId } : {}) },
      };
      const comment = await this.rules.run(() => this.api.invoke(postsAddComment, params));
      this.content.reset();
      this.published.emit(comment);
    } catch (error) {
      // The text stays, so that nothing is lost.
      this.error.set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
