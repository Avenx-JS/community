import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router, UrlTree } from '@angular/router';
import { AccountNotices } from '../errors/account-notices';
import { RETURN_URL, safeReturnUrl } from './return-url';
import { Session } from './session';

// For usability only: the API decides what an account may do.

/** Sends guests to the login, and back afterwards. */
export const signedInOnly: CanActivateFn = async (_route, state) => {
  const session = inject(Session);
  const router = inject(Router);
  await session.restored();
  return session.user() ? true : loginUrl(router, state.url);
};

/** For login and registration: sends signed-in users on. */
export const guestOnly: CanActivateFn = async (route) => {
  const session = inject(Session);
  const router = inject(Router);
  const notices = inject(AccountNotices);
  await session.restored();
  return session.user()
    ? router.parseUrl(urlAfterSignIn(notices, route.queryParamMap.get(RETURN_URL)))
    : true;
};

export function urlAfterSignIn(notices: AccountNotices, returnUrl: string | null): string {
  return notices.restriction() ? '/account/restricted' : safeReturnUrl(returnUrl);
}

export function loginUrl(router: Router, returnUrl: string): UrlTree {
  return router.createUrlTree(['/auth/login'], { queryParams: { [RETURN_URL]: returnUrl } });
}

/** Whether `route` or a page inside it is only for signed-in users. */
export function needsSignIn(route: ActivatedRouteSnapshot): boolean {
  return (
    !!route.routeConfig?.canActivate?.includes(signedInOnly) || route.children.some(needsSignIn)
  );
}
