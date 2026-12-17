import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccountNotices } from '../core/errors/account-notices';

/**
 * The way forward for a restricted account or an unconfirmed address, on every
 * page. A notice with a link rather than a redirect: the API refuses in the
 * middle of writing a comment, and leaving the page would lose the text.
 */
@Component({
  selector: 'app-account-notice',
  imports: [DatePipe, RouterLink],
  // The live region stays in the page, so that a new notice is announced.
  template: `
    <div role="alert">
      @if (notices.restriction(); as restriction) {
        <p>
          @if (restriction.type === 'ban') {
            Your account is banned.
          } @else if (restriction.expiresAt) {
            Your account is suspended until {{ restriction.expiresAt | date: 'medium' }}.
          } @else {
            Your account is suspended.
          }
          <a routerLink="/account/restricted">What this means and how to appeal</a>
        </p>
      } @else if (notices.emailUnverified()) {
        <p>
          Confirm your email address to post, comment and upload.
          <a routerLink="/account/confirm-email">Confirm your email address</a>
        </p>
      }
    </div>
  `,
  styles: `
    p {
      padding: var(--space-3) var(--space-4);
      background: var(--color-warning-soft);
      color: var(--color-warning);
      text-align: center;
    }
    a {
      color: inherit;
      font-weight: var(--weight-medium);
    }
  `,
})
export class AccountNotice {
  protected readonly notices = inject(AccountNotices);
}
