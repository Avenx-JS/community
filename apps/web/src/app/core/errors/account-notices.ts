import { Injectable, signal } from '@angular/core';
import { AccountRestriction, ApiFailure } from './api-error';

/**
 * What stands between the account and the platform, as learned from the API:
 * a restriction, or an unconfirmed email address. Shown on every page by
 * layout/account-notice.
 */
@Injectable({ providedIn: 'root' })
export class AccountNotices {
  private readonly restrictionState = signal<AccountRestriction | null>(null);
  private readonly emailUnverifiedState = signal(false);

  readonly restriction = this.restrictionState.asReadonly();
  readonly emailUnverified = this.emailUnverifiedState.asReadonly();

  /** From every failed API call (apiErrorInterceptor). */
  report(failure: ApiFailure): void {
    if (failure.kind === 'restricted') {
      this.setRestriction(failure.restriction);
    } else if (failure.kind === 'email-unverified') {
      this.emailUnverifiedState.set(true);
    }
  }

  /** Also for the `restriction` of a sign-in or refresh, which carries the ID; null if none. */
  setRestriction(restriction: AccountRestriction | null): void {
    // A later 403 has no ID: keep the known one.
    this.restrictionState.update(
      (known) => restriction && { ...restriction, id: restriction.id ?? known?.id ?? null },
    );
  }

  emailConfirmed(): void {
    this.emailUnverifiedState.set(false);
  }

  /** The next account must not see the notices of this one. */
  clear(): void {
    this.restrictionState.set(null);
    this.emailUnverifiedState.set(false);
  }
}
