import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AccountNotices } from './account-notices';
import { toApiError } from './api-error';

/**
 * Turns every failed request into an ApiError and reports the cases that are
 * handled globally. It still throws them: the caller has to leave its loading
 * state. It never repeats a request.
 */
export const apiErrorInterceptor: HttpInterceptorFn = (request, next) => {
  const notices = inject(AccountNotices);
  return next(request).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => error);
      }
      const apiError = toApiError(error);
      notices.report(apiError.failure);
      return throwError(() => apiError);
    }),
  );
};
