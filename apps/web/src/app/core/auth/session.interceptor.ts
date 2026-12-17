import { HttpErrorResponse, HttpEvent, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, Observable, switchMap, throwError } from 'rxjs';
import { ApiConfiguration } from '../api/generated/api-configuration';
import { Session, SESSION_REQUEST } from './session';

/**
 * Sends the access token to the API, and to nothing else. After a 401 it
 * renews the token and repeats the request once: the API refused it before
 * doing anything, so this is safe for writes too.
 */
export const sessionInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.startsWith(`${inject(ApiConfiguration).rootUrl}/`)) {
    return next(request);
  }

  const token = request.context.get(SESSION_REQUEST);
  if (token !== undefined) {
    // keepalive: a reload must not cut off a refresh. The API would have
    // replaced the refresh token, and the browser still have the used one.
    return next(authorize(request.clone({ keepalive: true }), token));
  }

  const session = inject(Session);
  return from(session.credential()).pipe(
    switchMap((credential) =>
      next(authorize(request, credential?.accessToken ?? null)).pipe(
        catchError((error: unknown): Observable<HttpEvent<unknown>> => {
          if (!credential || !(error instanceof HttpErrorResponse) || error.status !== 401) {
            return throwError(() => error);
          }
          return from(session.renew(credential)).pipe(
            switchMap((renewed) =>
              renewed ? next(authorize(request, renewed.accessToken)) : throwError(() => error),
            ),
          );
        }),
      ),
    ),
  );
};

function authorize(request: HttpRequest<unknown>, token: string | null): HttpRequest<unknown> {
  return token === null
    ? request
    : request.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
}
