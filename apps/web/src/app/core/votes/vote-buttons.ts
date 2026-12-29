import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { Router } from '@angular/router';
import { Api } from '../api/generated/api';
import { commentsCastVote } from '../api/generated/fn/comments/comments-cast-vote';
import { commentsWithdrawVote } from '../api/generated/fn/comments/comments-withdraw-vote';
import { postsCastVote } from '../api/generated/fn/posts/posts-cast-vote';
import { postsWithdrawVote } from '../api/generated/fn/posts/posts-withdraw-vote';
import { loginUrl } from '../auth/guards';
import { Session } from '../auth/session';
import { describeError } from '../errors/describe-error';
import { RulesConsent } from '../rules/rules-consent';
import { Icon } from '../../shared/ui/icon';

export type VoteValue = -1 | 1;

/** A post or comment as the API returns it. */
export interface Votable {
  readonly id: string;
  readonly upvotes: number;
  readonly downvotes: number;
  readonly own_vote: VoteValue | null;
}

interface VoteCounts {
  readonly upvotes: number;
  readonly downvotes: number;
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const exact = new Intl.NumberFormat('en');

/** "1.2K" on screen, "1,234 upvotes" for a screen reader. */
function describeCount(count: number, singular: string) {
  return {
    short: compact.format(count),
    full: `${exact.format(count)} ${singular}${count === 1 ? '' : 's'}`,
  };
}

/**
 * Upvote and downvote for a post or comment, each with its own count. Shows a
 * vote at once and sends it after; if the API refuses, the vote returns to what
 * the API last confirmed. Guests are sent to the login, and back afterwards.
 */
@Component({
  selector: 'app-vote-buttons',
  imports: [Icon, MatIconButton],
  template: `
    <div class="votes" role="group" [attr.aria-label]="label()">
      <button
        matIconButton
        type="button"
        aria-label="Upvote"
        [attr.aria-pressed]="wanted() === 1"
        [disabled]="disabled()"
        (click)="cast(1)"
      >
        <app-icon name="thumb_up" [filled]="wanted() === 1" />
      </button>
      <span class="count" data-kind="up">
        <span aria-hidden="true">{{ upvotes().short }}</span>
        <span class="visually-hidden">{{ upvotes().full }}</span>
      </span>
      <button
        matIconButton
        type="button"
        aria-label="Downvote"
        data-vote="down"
        [attr.aria-pressed]="wanted() === -1"
        [disabled]="disabled()"
        (click)="cast(-1)"
      >
        <app-icon name="thumb_down" [filled]="wanted() === -1" />
      </button>
      <span class="count" data-kind="down">
        <span aria-hidden="true">{{ downvotes().short }}</span>
        <span class="visually-hidden">{{ downvotes().full }}</span>
      </span>
    </div>
    @if (error(); as error) {
      <p class="error" role="alert">{{ error }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .votes {
      display: inline-flex;
      align-items: center;
      padding-inline-end: var(--space-3);
      border-radius: 999px;
      background: var(--mat-sys-surface-container);
    }
    button {
      --mat-icon-button-state-layer-size: 40px;
      --mat-icon-button-icon-size: 20px;
      --mat-icon-button-icon-color: var(--mat-sys-on-surface-variant);
      padding: 10px;
    }
    button[aria-pressed='true'] {
      --mat-icon-button-icon-color: var(--mat-sys-primary);
    }
    button[data-vote='down'][aria-pressed='true'] {
      --mat-icon-button-icon-color: var(--mat-sys-tertiary);
    }
    .count {
      min-inline-size: 1ch;
      font-size: 0.875rem;
      font-variant-numeric: tabular-nums;
      font-weight: 650;
    }
    .count[data-kind='up'] {
      margin-inline-end: var(--space-1);
    }
    .error {
      margin-block-start: var(--space-1);
      color: var(--mat-sys-error);
      font-size: 0.875rem;
    }
  `,
})
export class VoteButtons {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly rules = inject(RulesConsent);
  private readonly session = inject(Session);

  readonly target = input.required<'post' | 'comment'>();
  readonly item = input.required<Votable>();
  /** Names what is voted on, such as "Vote on the comment by sam". */
  readonly label = input.required<string>();
  /** For removed content, which takes no votes. */
  readonly disabled = input(false);

  /** What the API last confirmed. */
  private readonly confirmed = linkedSignal(() => ({
    upvotes: this.item().upvotes,
    downvotes: this.item().downvotes,
    vote: this.item().own_vote,
  }));
  /** What the user chose last. Sent until the API has it. */
  protected readonly wanted = linkedSignal(() => this.item().own_vote);
  /** The confirmed counts, with the confirmed vote replaced by the wanted one. */
  private readonly counts = computed<VoteCounts>(() => {
    const { upvotes, downvotes, vote } = this.confirmed();
    const wanted = this.wanted();
    const change = (value: VoteValue) => Number(wanted === value) - Number(vote === value);
    return { upvotes: upvotes + change(1), downvotes: downvotes + change(-1) };
  });
  protected readonly upvotes = computed(() => describeCount(this.counts().upvotes, 'upvote'));
  protected readonly downvotes = computed(() => describeCount(this.counts().downvotes, 'downvote'));
  protected readonly error = signal<string | null>(null);
  private sending = false;

  /** The same value again withdraws the vote. */
  protected async cast(value: VoteValue): Promise<void> {
    this.error.set(null);
    await this.session.restored();
    if (!this.session.user()) {
      void this.router.navigateByUrl(loginUrl(this.router, this.router.url));
      return;
    }
    this.wanted.set(this.wanted() === value ? null : value);
    if (!this.sending) {
      await this.send();
    }
  }

  // One request at a time, so that the answers cannot overtake each other.
  // Clicks in between only change what is sent next.
  private async send(): Promise<void> {
    const item = this.item();
    const current = () => this.item() === item;
    this.sending = true;
    try {
      while (current() && this.wanted() !== this.confirmed().vote) {
        const vote = this.wanted();
        try {
          const { upvotes, downvotes } = await this.rules.run(() => this.request(item.id, vote));
          if (current()) {
            this.confirmed.set({ upvotes, downvotes, vote });
          }
        } catch (error) {
          if (current()) {
            this.wanted.set(this.confirmed().vote);
            this.error.set(describeError(error).message);
          }
          return;
        }
      }
    } finally {
      this.sending = false;
    }
  }

  private request(id: string, vote: VoteValue | null): Promise<VoteCounts> {
    if (this.target() === 'post') {
      return vote === null
        ? this.api.invoke(postsWithdrawVote, { id })
        : this.api.invoke(postsCastVote, { id, body: { value: vote } });
    }
    return vote === null
      ? this.api.invoke(commentsWithdrawVote, { id })
      : this.api.invoke(commentsCastVote, { id, body: { value: vote } });
  }
}
