import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import {
  provideRouter,
  TitleStrategy,
  withComponentInputBinding,
  withInMemoryScrolling,
} from '@angular/router';

import { routes } from './app.routes';
import { provideApi } from './core/api/provide-api';
import { provideSession } from './core/auth/provide-session';
import { sessionInterceptor } from './core/auth/session.interceptor';
import { PageTitleStrategy } from './core/rendering/page-meta';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
    ),
    // No event replay and no incremental hydration: both need an inline script,
    // which the Content Security Policy blocks.
    provideClientHydration(),
    { provide: TitleStrategy, useExisting: PageTitleStrategy },
    provideApi(sessionInterceptor),
    provideSession(),
  ],
};
