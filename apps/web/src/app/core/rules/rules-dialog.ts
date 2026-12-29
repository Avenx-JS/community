import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  resource,
  viewChild,
} from '@angular/core';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';
import { LoadingState } from '../../shared/states/loading-state';
import { Button } from '../../shared/ui/button';
import { Dialog } from '../../shared/ui/dialog';
import { Skeleton } from '../../shared/ui/skeleton';
import { Api } from '../api/generated/api';
import { communityRulesAccept } from '../api/generated/fn/communities/community-rules-accept';
import { communityRulesGetCurrent } from '../api/generated/fn/communities/community-rules-get-current';
import { failureOf } from '../errors/api-error';
import { describeError } from '../errors/describe-error';
import { RulesConsent } from './rules-consent';

/** Shows the rules of a community and accepts them, when `RulesConsent` asks for it. */
@Component({
  selector: 'app-rules-dialog',
  imports: [Button, Dialog, ErrorState, LoadingState, Skeleton],
  template: `
    <app-dialog
      [heading]="'Rules of ' + (consent.request()?.community ?? 'the community')"
      [open]="consent.request() !== null"
      (openChange)="$event || consent.request()?.answer(false)"
    >
      @if (rules.error(); as error) {
        <app-error-state [error]="describe(error)" (retry)="rules.reload()" />
      } @else if (rules.hasValue()) {
        @if (changed()) {
          <p #notice class="changed" tabindex="-1">
            The rules have changed in the meantime. Please read the new version.
          </p>
        } @else {
          <p>Accept the rules to join, vote and comment here. If they change, we ask you again.</p>
        }
        <ol>
          @for (rule of rules.value().items; track rule.position) {
            <li>
              <h3>{{ rule.title }}</h3>
              @if (rule.body) {
                <p class="body">{{ rule.body }}</p>
              }
            </li>
          }
        </ol>
        @if (error(); as error) {
          <app-error-state [error]="error" [retryable]="false" />
        }
      } @else if (consent.request()) {
        <app-loading-state label="Loading the rules…">
          <app-skeleton [lines]="4" />
        </app-loading-state>
      }
      <button dialogAction appButton type="button" (click)="consent.request()?.answer(false)">
        Not now
      </button>
      @if (rules.hasValue()) {
        <button dialogAction appButton type="button" variant="primary" (click)="accept()">
          {{ busy() ? 'Accepting…' : 'Accept the rules' }}
        </button>
      }
    </app-dialog>
  `,
  styles: `
    ol {
      display: grid;
      gap: var(--space-4);
      padding-inline-start: var(--space-6);
    }
    li {
      overflow-wrap: anywhere;
    }
    h3 {
      font-size: var(--text-md);
    }
    .body {
      white-space: pre-wrap;
    }
    .changed {
      padding: var(--space-3) var(--space-4);
      border-radius: var(--radius-sm);
      background: var(--color-warning-soft);
      color: var(--color-warning);
    }
  `,
})
export class RulesDialog {
  private readonly api = inject(Api);
  private readonly injector = inject(Injector);
  protected readonly consent = inject(RulesConsent);
  protected readonly describe = describeError;

  protected readonly rules = resource({
    params: () => this.consent.request() ?? undefined,
    loader: ({ params }) => this.load(params.community),
  });

  // All of it belongs to one request, and starts anew with the next.
  protected readonly busy = this.perRequest(false);
  protected readonly changed = this.perRequest(false);
  protected readonly error = this.perRequest<ErrorDescription | null>(null);
  private readonly notice = viewChild<ElementRef<HTMLElement>>('notice');

  protected async accept(): Promise<void> {
    const request = this.consent.request();
    if (!request || this.busy() || !this.rules.hasValue()) {
      return;
    }
    const { version } = this.rules.value();
    // Closed meanwhile: the user no longer wants the action.
    const current = () => this.consent.request() === request;
    this.busy.set(true);
    this.error.set(null);
    try {
      // The version on the screen: the API refuses any but the latest.
      const accepted = version === null || (await this.send(request.community, version));
      if (accepted) {
        if (current()) {
          request.answer(true);
        }
        return;
      }
      const latest = await this.load(request.community);
      if (current()) {
        this.rules.set(latest);
        this.changed.set(true);
        // Back to the top, where the new version starts.
        afterNextRender(() => this.notice()?.nativeElement.focus(), { injector: this.injector });
      }
    } catch (error) {
      if (current()) {
        this.error.set(describeError(error));
      }
    } finally {
      if (current()) {
        this.busy.set(false);
      }
    }
  }

  private load(name: string) {
    return this.api.invoke(communityRulesGetCurrent, { name });
  }

  /** False if this is not the current version any more. */
  private async send(name: string, version: number): Promise<boolean> {
    try {
      await this.api.invoke(communityRulesAccept, { name, body: { version } });
      return true;
    } catch (error) {
      if (failureOf(error).kind === 'conflict') {
        return false;
      }
      throw error;
    }
  }

  private perRequest<T>(initial: T) {
    return linkedSignal<unknown, T>({
      source: this.consent.request,
      computation: () => initial,
    });
  }
}
