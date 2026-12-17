# Web client

The web client of the Avenx.js community platform: Angular 21 with standalone
components, SCSS and [Vitest](https://vitest.dev/). It talks to the REST API in
[`apps/api`](../api/README.md).

## Commands

Run them from `apps/web`, after `npm install`.

| Command | What it does |
| --- | --- |
| `npm start` | Development server on `http://localhost:4200/`, reloads on changes; proxies `/api` to the API |
| `npm run build` | Production build into `dist/` |
| `npm test` | Unit tests; watches for changes in a terminal |
| `npm test -- --watch=false` | Unit tests, one run |
| `npm run lint` | ESLint with Prettier; `npm run lint -- --fix` fixes what it can |

## Talking to the API

The base URL of the API is `/api`, relative, in development and production
alike: `GET /posts/:id` in the API documentation is `/api/posts/:id` here. Never
write a host into the client.

- In development, `proxy.conf.json` forwards `/api/...` to the API on
  `http://127.0.0.1:3000` and strips the prefix.
- In production, nginx does the same and serves the client for every other path
  (see [Deployment](../../README.md#deployment)).
- The `url` of a media object is relative to the API when it starts with `/`
  (`/media/:id/file`), so it needs the prefix too. With `MEDIA_PUBLIC_BASE_URL`
  set it is absolute and used as it is.

No route of the client may start with `/api`.

Sign-in uses the API's cookie mode: the refresh token is in an HttpOnly cookie, the
access token only in memory. Read
[Browser clients](../api/README.md#browser-clients-the-refresh-token-cookie) first,
in particular why only one tab may refresh at a time.

### Content Security Policy

nginx serves the client with a policy that allows scripts, styles, images and
requests from its own origin only, and no inline scripts. The development server
does not set it, so check a production build behind nginx when you add an
external resource. Inlining critical CSS is off in `angular.json` because it
relies on an inline event handler, which the policy blocks.

## Rendering

Public pages will be rendered on the server, as a guest, and everything else in the
browser. This is decided but not set up yet; today every page is rendered in the
browser. Until then, write code that could run on a server: no `window`,
`document` or storage outside `afterNextRender` or an `isPlatformBrowser` check.

[Rendering of the web client](../../docs/architecture/web-rendering.md) has the
reasons, the list of pages and the rules for private and removed content.

## Structure

```
src/app/
  core/      auth, API client, interceptors, guards, error handling
  layout/    shell, header, navigation
  shared/    reusable UI components, pipes
  features/  home, not-found, auth, feed, communities, posts, notifications,
             modmail, moderation, admin
```

This is the agreed layout, not a list of what exists: a folder is created
together with its first file.

### Dependency rule

| Folder | May import from |
| --- | --- |
| `features/<name>` | `core`, `shared`, and its own folder, **never another feature** |
| `layout` | `core`, `shared` |
| `core` | `shared` |
| `shared` | nothing else in `src/app` |

Code that two features need moves to `shared` if it is presentation, and to
`core` if it holds state or talks to the API. Features reach each other through
links, not imports. Only `app.routes.ts` refers to features, through lazy imports.

`npm run lint` enforces this rule (`eslint.config.mjs`). Change both together.

### Routes

Every feature is lazy loaded, so its code is not part of the initial bundle:

- A feature has its own routes file, `features/<name>/<name>.routes.ts`, which
  `app.routes.ts` loads with `loadChildren`.
- A single page without child routes can use `loadComponent` instead, like
  `features/not-found`.
- Every page route sets a `title`.
- The `**` route stays last in `app.routes.ts`.
