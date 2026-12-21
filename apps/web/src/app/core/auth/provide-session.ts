import { isPlatformBrowser } from '@angular/common';
import {
  effect,
  EnvironmentProviders,
  inject,
  PLATFORM_ID,
  provideEnvironmentInitializer,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { loginUrl, needsSignIn } from './guards';
import { Session } from './session';

/** Restores the session when the application starts, and reacts to its end. */
export function provideSession(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }
    const session = inject(Session);
    const router = inject(Router);
    void session.restored();

    // Guards only run on navigation, but a session can end at any time, also
    // from another tab.
    let wasSignedIn = false;
    effect(() => {
      const signedIn = session.user() !== null;
      if (wasSignedIn && !signedIn && needsSignIn(router.routerState.snapshot.root)) {
        untracked(() => void router.navigateByUrl(loginUrl(router, router.url)));
      }
      wasSignedIn = signedIn;
    });
  });
}
