import { HttpInterceptorFn } from '@angular/common/http';
import { inject, RESPONSE_INIT } from '@angular/core';
import { tap } from 'rxjs';
import { failureOf } from '../errors/api-error';

const DEFAULT_RETRY_SECONDS = 30;

/**
 * Turns an outage of the API into a 503 for the page: with a 200 or a 404, a
 * search engine would replace or drop what it knows. Does nothing in the
 * browser, where there is no response to change.
 */
export const serverResponseInterceptor: HttpInterceptorFn = (request, next) => {
  const response = inject(RESPONSE_INIT, { optional: true });
  if (!response) {
    return next(request);
  }
  return next(request).pipe(
    tap({
      error: (error: unknown) => {
        const failure = failureOf(error);
        switch (failure.kind) {
          case 'rate-limited':
            unavailable(response, failure.retryAfterSeconds);
            break;
          case 'network':
          case 'server':
          case 'unexpected':
            unavailable(response, null);
            break;
        }
      },
    }),
  );
};

function unavailable(response: ResponseInit, retryAfterSeconds: number | null): void {
  const headers = new Headers(response.headers);
  headers.set('Retry-After', String(retryAfterSeconds ?? DEFAULT_RETRY_SECONDS));
  response.headers = headers;
  response.status = 503;
}
