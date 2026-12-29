import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  resource,
  viewChild,
} from '@angular/core';
import { FormControl } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { communitiesFindSubscription } from '../../core/api/generated/fn/communities/communities-find-subscription';
import { communitiesSubscribe } from '../../core/api/generated/fn/communities/communities-subscribe';
import { communitiesUnsubscribe } from '../../core/api/generated/fn/communities/communities-unsubscribe';
import { communitySettingsOwnJoinRequest } from '../../core/api/generated/fn/communities/community-settings-own-join-request';
import { communitySettingsRequestToJoin } from '../../core/api/generated/fn/communities/community-settings-request-to-join';
import { CommunityResponse, JoinRequestResponse } from '../../core/api/generated/models';
import { loginUrl } from '../../core/auth/guards';
import { Session } from '../../core/auth/session';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { RulesConsent } from '../../core/rules/rules-consent';
import { TextField } from '../../shared/forms/text-field';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';
import { Button } from '../../shared/ui/button';
import { Dialog } from '../../shared/ui/dialog';

// The limit of the API (communities/dto).
const MAX_MESSAGE = 500;

/** Joining and leaving a community, or asking to join where the moderators decide. */
@Component({
  selector: 'app-membership',
  imports: [Button, Dialog, ErrorState, RouterLink, TextField],
  template: `
    @if (!session.user()) {
      @if (session.settled() || session.presumedGuest()) {
        <a appButton variant="primary" [routerLink]="signIn()">
          {{ community().visibility === 'public' ? 'Sign in to join' : 'Sign in to ask to join' }}
        </a>
      }
    } @else if (membership.error(); as error) {
      <app-error-state [error]="describe(error)" (retry)="membership.reload()" />
    } @else if (membership.hasValue()) {
      <p #status class="status" role="status" tabindex="-1">{{ statusText() }}</p>
      @if (subscribed() || joinsDirectly()) {
        <!-- One button for both, so that it keeps the focus. -->
        <button
          appButton
          type="button"
          [variant]="subscribed() ? 'secondary' : 'primary'"
          (click)="toggle()"
        >
          {{ buttonText() }}
        </button>
      } @else if (request()?.status !== 'pending') {
        <button appButton type="button" variant="primary" (click)="openRequest()">
          Ask to join
        </button>
      }
    }
    @if (error(); as error) {
      <app-error-state [error]="error" [retryable]="false" />
    }

    <app-dialog [heading]="'Ask to join ' + community().name" [(open)]="asking">
      <p>The moderators decide who can join.</p>
      <form id="join-request" novalidate (submit)="$event.preventDefault(); ask()">
        <app-text-field
          fieldId="join-message"
          label="Message to the moderators (optional)"
          autocomplete="off"
          [hint]="'At most ' + maxMessage + ' characters.'"
          [rows]="4"
          [control]="message"
          [error]="messageError()"
        />
      </form>
      @if (requestError(); as error) {
        <app-error-state [error]="error" [retryable]="false" />
      }
      <button dialogAction appButton type="button" (click)="asking.set(false)">Cancel</button>
      <button dialogAction appButton type="submit" form="join-request" variant="primary">
        {{ busy() ? 'Sending…' : 'Send request' }}
      </button>
    </app-dialog>

    <app-dialog [heading]="'Leave ' + community().name + '?'" [(open)]="leaving">
      <p>To come back, you have to ask the moderators again.</p>
      <button dialogAction appButton type="button" (click)="leaving.set(false)">Cancel</button>
      <button dialogAction appButton type="button" variant="danger" (click)="confirmLeave()">
        Leave
      </button>
    </app-dialog>
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
      min-block-size: var(--control-size);
    }
    .status {
      color: var(--color-muted);
    }
    .status:empty {
      display: none;
    }
  `,
})
export class Membership {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly rules = inject(RulesConsent);
  private readonly injector = inject(Injector);
  protected readonly session = inject(Session);
  protected readonly describe = describeError;
  protected readonly maxMessage = MAX_MESSAGE;

  readonly community =
    input.required<Pick<CommunityResponse, 'name' | 'visibility' | 'creator_id'>>();
  /** Whether the user is one of the moderators, who need no request. */
  readonly moderates = input(false);
  /** After joining or leaving: the user may see something else now. */
  readonly changed = output();

  private readonly key = computed(
    () => {
      const user = this.session.user();
      const { name, visibility } = this.community();
      return user ? { name, visibility, user: user.id } : undefined;
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  protected readonly membership = resource({
    params: () => this.key(),
    loader: async ({ params: { name, visibility } }) => {
      const { subscribed } = await this.api.invoke(communitiesFindSubscription, { name });
      return {
        subscribed,
        request: subscribed || visibility === 'public' ? null : await this.ownRequest(name),
      };
    },
  });
  protected readonly subscribed = computed(
    () => this.membership.hasValue() && this.membership.value().subscribed,
  );
  protected readonly request = computed(() =>
    this.membership.hasValue() ? this.membership.value().request : null,
  );
  private readonly created = computed(
    () => this.session.user()?.id === this.community().creator_id,
  );
  protected readonly joinsDirectly = computed(
    () => this.community().visibility === 'public' || this.created() || this.moderates(),
  );

  protected readonly statusText = computed(() => {
    if (this.subscribed()) {
      return 'You are a member.';
    }
    if (this.created()) {
      return 'You created this community. Join it to see its posts in your feed.';
    }
    if (this.joinsDirectly()) {
      return '';
    }
    switch (this.request()?.status) {
      case 'pending':
        return 'You have asked to join. The moderators have not decided yet.';
      case 'denied':
        return 'The moderators declined your request. You can ask again seven days after that.';
      default:
        return 'The moderators decide who can join.';
    }
  });
  protected readonly signIn = computed(() =>
    loginUrl(this.router, `/communities/${this.community().name}`),
  );

  // All of it belongs to one user and community, and starts anew with the next.
  protected readonly busy = this.perViewer(false);
  protected readonly error = this.perViewer<ErrorDescription | null>(null);
  protected readonly requestError = this.perViewer<ErrorDescription | null>(null);
  protected readonly messageError = this.perViewer<string | null>(null);
  protected readonly asking = this.perViewer(false);
  protected readonly leaving = this.perViewer(false);
  protected readonly message = new FormControl('', { nonNullable: true });
  protected readonly buttonText = computed(() => {
    if (this.busy()) {
      return this.subscribed() ? 'Leaving…' : 'Joining…';
    }
    return this.subscribed() ? 'Leave' : 'Join';
  });

  private readonly status = viewChild<ElementRef<HTMLElement>>('status');
  private readonly messageField = viewChild(TextField);

  protected async toggle(): Promise<void> {
    if (!this.subscribed()) {
      await this.send(communitiesSubscribe, true);
    } else if (this.joinsDirectly()) {
      await this.send(communitiesUnsubscribe, false);
    } else {
      this.leaving.set(true);
    }
  }

  protected async confirmLeave(): Promise<void> {
    this.leaving.set(false);
    await this.send(communitiesUnsubscribe, false);
  }

  protected openRequest(): void {
    this.message.reset();
    this.messageError.set(null);
    this.requestError.set(null);
    this.asking.set(true);
  }

  protected async ask(): Promise<void> {
    const key = this.key();
    if (!key || this.busy()) {
      return;
    }
    const message = this.message.value.trim();
    this.requestError.set(null);
    this.messageError.set(
      message.length > MAX_MESSAGE ? `Use at most ${MAX_MESSAGE} characters.` : null,
    );
    if (this.messageError()) {
      this.messageField()?.focus();
      return;
    }
    const { name } = key;
    this.busy.set(true);
    try {
      const request = await this.rules.run(() =>
        this.api.invoke(communitySettingsRequestToJoin, {
          name,
          body: message ? { message } : {},
        }),
      );
      if (this.key() === key) {
        this.membership.set({ subscribed: false, request });
        this.asking.set(false);
        this.focusStatus();
      }
    } catch (error) {
      if (this.key() !== key) {
        return;
      }
      if (failureOf(error).kind === 'conflict') {
        // The API does not say why: asked in another tab, accepted meanwhile,
        // or declined less than seven days ago. The new state tells.
        this.requestError.set({
          message: 'You cannot ask at the moment. Close this to see the current state.',
          canRetry: false,
        });
        this.membership.reload();
        this.changed.emit();
      } else {
        this.requestError.set(describeError(error));
      }
    } finally {
      if (this.key() === key) {
        this.busy.set(false);
      }
    }
  }

  private async send(
    action: typeof communitiesSubscribe | typeof communitiesUnsubscribe,
    subscribed: boolean,
  ): Promise<void> {
    const key = this.key();
    if (!key || this.busy()) {
      return;
    }
    const { name } = key;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.rules.run(() => this.api.invoke(action, { name }));
      if (this.key() === key) {
        this.membership.set({ subscribed, request: null });
        if (!subscribed && !this.joinsDirectly()) {
          // Another button takes the place of the one that had the focus.
          this.focusStatus();
        }
        this.changed.emit();
      }
    } catch (error) {
      if (this.key() === key) {
        this.error.set(describeError(error));
      }
    } finally {
      if (this.key() === key) {
        this.busy.set(false);
      }
    }
  }

  private async ownRequest(name: string): Promise<JoinRequestResponse | null> {
    try {
      return await this.api.invoke(communitySettingsOwnJoinRequest, { name });
    } catch (error) {
      if (failureOf(error).kind === 'not-found') {
        return null;
      }
      throw error;
    }
  }

  private focusStatus(): void {
    afterNextRender(() => this.status()?.nativeElement.focus(), { injector: this.injector });
  }

  private perViewer<T>(initial: T) {
    return linkedSignal<unknown, T>({ source: this.key, computation: () => initial });
  }
}
