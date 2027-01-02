import { RenderMode, ServerRoute } from '@angular/ssr';

const NOT_INDEXED = { 'X-Robots-Tag': 'noindex' };

/**
 * Where each page is rendered (docs/architecture/web-rendering.md). A page that
 * is not listed is rendered in the browser and kept out of search engines, so a
 * forgotten entry cannot publish anything.
 */
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Server },
  { path: 'communities', renderMode: RenderMode.Server },
  { path: 'communities/:name', renderMode: RenderMode.Server },
  { path: 'privacy', renderMode: RenderMode.Server },
  { path: 'terms', renderMode: RenderMode.Server },

  // Every other route of app.routes.ts, with one segment and with more.
  { path: '*', renderMode: RenderMode.Client, headers: NOT_INDEXED },
  { path: '*/**', renderMode: RenderMode.Client, headers: NOT_INDEXED },
  // Only the not-found page: a path that no route of app.routes.ts matches.
  { path: '**', renderMode: RenderMode.Client, headers: NOT_INDEXED, status: 404 },
];
