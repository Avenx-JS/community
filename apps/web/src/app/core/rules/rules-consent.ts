import { effect, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';
import { Session } from '../auth/session';
import { failureOf } from '../errors/api-error';

export interface RulesRequest {
  /** Name of the community. */
  readonly community: string;
  readonly userId: string | null;
  readonly accepted: Promise<boolean>;
  readonly answer: (accepted: boolean) => void;
}

/**
 * Lets the user accept the rules of a community when the API asks for it. Wrap
 * every request that takes part in a community:
 *
 *     await this.rules.run(() => this.api.invoke(postsCastVote, { id, body }));
 *
 * `<app-rules-dialog>`, in the shell, shows the rules.
 */
@Injectable({ providedIn: 'root' })
export class RulesConsent {
  private readonly session = inject(Session);
  private readonly state = signal<RulesRequest | null>(null);

  /** What the dialog asks at the moment. */
  readonly request = this.state.asReadonly();

  constructor() {
    // Nobody may accept for someone else who has signed in from another tab.
    effect(() => {
      const request = this.state();
      if (request && request.userId !== this.userId()) {
        request.answer(false);
      }
    });
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.state()?.answer(false));
  }

  /**
   * Runs the action. If the API refuses it because of the rules, asks the user
   * to accept them and runs it once more. Throws the refusal if they do not.
   */
  async run<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      const community = communityToAccept(error);
      if (community === null || !(await this.ask(community))) {
        throw error;
      }
    }
    return action();
  }

  private async ask(community: string): Promise<boolean> {
    const open = this.state();
    if (open) {
      // Two votes sent in quick succession. For another community the user
      // has to repeat the action: one dialog after the other would confuse.
      return open.community === community && open.accepted;
    }
    let resolve!: (accepted: boolean) => void;
    const promise = new Promise<boolean>((done) => (resolve = done));
    this.state.set({
      community,
      userId: this.userId(),
      accepted: promise,
      answer: (accepted) => {
        this.state.set(null);
        resolve(accepted);
      },
    });
    return promise;
  }

  private userId(): string | null {
    return this.session.user()?.id ?? null;
  }
}

function communityToAccept(error: unknown): string | null {
  const failure = failureOf(error);
  if (failure.kind !== 'forbidden' || failure.reason !== 'community_rules_not_accepted') {
    return null;
  }
  const { community } = failure.details;
  return typeof community === 'string' ? community : null;
}
