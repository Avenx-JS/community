import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Api } from '../api/generated/api';
import { usersGetOwnProfile } from '../api/generated/fn/users/users-get-own-profile';
import { usersListUserCommunities } from '../api/generated/fn/users/users-list-user-communities';
import { AuthUserResponse, OwnProfileResponse } from '../api/generated/models';
import { Session } from './session';

const PAGE_SIZE = 100;

/**
 * The profile and the powers of the signed-in user, loaded when the user
 * changes. For usability only, such as which navigation entries to show: the
 * API decides what is allowed. Until something is loaded, and if that fails,
 * the user counts as one without powers.
 */
@Injectable({ providedIn: 'root' })
export class Account {
  private readonly api = inject(Api);
  private readonly session = inject(Session);

  private readonly profileState = signal<OwnProfileResponse | null>(null);
  private readonly moderatesState = signal(false);

  readonly profile = this.profileState.asReadonly();
  readonly isAdmin = computed(() => this.profile()?.role === 'admin');
  /**
   * Whether the user created or moderates a community. The platform role
   * `moderator` does not count: the API grants it nothing.
   */
  readonly moderates = this.moderatesState.asReadonly();

  constructor() {
    effect(() => {
      const user = this.session.user();
      untracked(() => {
        this.profileState.set(null);
        this.moderatesState.set(false);
        if (user) {
          void this.load(user, this.api.invoke(usersGetOwnProfile), (profile) =>
            this.profileState.set(profile),
          );
          void this.load(user, this.findModerated(user), (moderates) =>
            this.moderatesState.set(moderates),
          );
        }
      });
    });
  }

  /** After creating a community. */
  createdCommunity(): void {
    this.moderatesState.set(true);
  }

  private async load<T>(
    user: AuthUserResponse,
    request: Promise<T>,
    apply: (value: T) => void,
  ): Promise<void> {
    try {
      const value = await request;
      // Another user may have signed in meanwhile.
      if (this.session.user() === user) {
        apply(value);
      }
    } catch {
      // Nothing the user asked for, so there is nothing to report.
    }
  }

  // The list is by name and also has the communities the user only wrote in.
  private async findModerated({ username }: AuthUserResponse): Promise<boolean> {
    for (let page = 1; ; page++) {
      const { items, total } = await this.api.invoke(usersListUserCommunities, {
        username,
        page,
        limit: PAGE_SIZE,
      });
      if (items.some(({ role }) => role !== 'contributor')) {
        return true;
      }
      if (items.length === 0 || page * PAGE_SIZE >= total) {
        return false;
      }
    }
  }
}
