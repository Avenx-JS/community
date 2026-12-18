import {
  FetchBackend,
  HttpBackend,
  HttpErrorResponse,
  HttpEvent,
  HttpRequest,
} from '@angular/common/http';
import {
  EnvironmentProviders,
  inject,
  Injectable,
  makeEnvironmentProviders,
  REQUEST,
} from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { ApiConfiguration } from '../api/generated/api-configuration';
import { injectRenderContext } from './render-context';

/** An API that does not answer must not hold up the page. */
const API_TIMEOUT_MS = 5_000;

/**
 * Sends the requests of a rendering to the API directly, on its internal
 * address. This happens behind all interceptors: the transfer cache stores the
 * answer under `/api/...`, where the browser looks for it.
 *
 * Nothing but the API can be reached, and the only header of the visitor that
 * goes along is X-Forwarded-For, unchanged: the API limits requests by it.
 */
@Injectable()
export class InternalApiBackend implements HttpBackend {
  private readonly fetch = inject(FetchBackend);
  private readonly rootUrl = inject(ApiConfiguration).rootUrl;
  private readonly context = injectRenderContext();
  private readonly forwardedFor = inject(REQUEST, { optional: true })?.headers.get(
    'X-Forwarded-For',
  );

  handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    // Angular has made the URL absolute, with the host of the page.
    const { pathname, search } = new URL(request.url, 'http://internal.invalid');
    if (!this.context || !pathname.startsWith(`${this.rootUrl}/`)) {
      return throwError(
        () =>
          new HttpErrorResponse({ url: request.url, statusText: 'Not available on the server' }),
      );
    }
    return this.fetch.handle(
      request.clone({
        url: this.context.apiUrl + pathname.slice(this.rootUrl.length) + search,
        timeout: API_TIMEOUT_MS,
        ...(this.forwardedFor ? { setHeaders: { 'X-Forwarded-For': this.forwardedFor } } : {}),
      }),
    );
  }
}

export function provideInternalApi(): EnvironmentProviders {
  return makeEnvironmentProviders([
    InternalApiBackend,
    { provide: HttpBackend, useExisting: InternalApiBackend },
  ]);
}
