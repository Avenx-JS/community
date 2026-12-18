import { inject, REQUEST_CONTEXT } from '@angular/core';

/** What server.ts hands to every rendering. */
export interface RenderContext {
  /** Where the server reaches the API, without a trailing slash. */
  apiUrl: string;
  /** Origin under which visitors reach the platform. */
  publicOrigin: string;
  /** Discards the page: the browser renders it instead. */
  fail: () => void;
}

/** Null in the browser, and while the routes are extracted at startup. */
export function injectRenderContext(): RenderContext | null {
  return inject(REQUEST_CONTEXT, { optional: true }) as RenderContext | null;
}
