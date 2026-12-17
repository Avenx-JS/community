import {
  HttpInterceptorFn,
  provideHttpClient,
  withFetch,
  withInterceptors,
} from '@angular/common/http';
import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import { apiErrorInterceptor } from '../errors/api-error.interceptor';
import { provideApiConfiguration } from './generated/api-configuration';

// The generated client below /api: nginx and the development server strip the
// prefix (README.md, "Talking to the API"). The application passes the session
// interceptor; tests of something else leave it out.
export function provideApi(...interceptors: HttpInterceptorFn[]): EnvironmentProviders {
  return makeEnvironmentProviders([
    // fetch: only there can a request outlive the page (session.interceptor.ts).
    provideHttpClient(withFetch(), withInterceptors([apiErrorInterceptor, ...interceptors])),
    provideApiConfiguration('/api'),
  ]);
}
