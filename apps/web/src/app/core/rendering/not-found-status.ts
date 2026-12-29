import { effect, inject, RESPONSE_INIT } from '@angular/core';

/**
 * Sends a page from the server with the status 404 while `notFound` is true, so
 * that search engines drop it. Does nothing in the browser. Call it in the
 * constructor of the page.
 */
export function notFoundStatus(notFound: () => boolean): void {
  const response = inject(RESPONSE_INIT, { optional: true });
  if (response) {
    effect(() => {
      if (notFound()) {
        response.status = 404;
      }
    });
  }
}
