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
| `npm run api:generate` | Regenerates the [API client](#the-generated-client); needs `npm install` in `apps/api`, but no database |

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

### Session

`Session` (`core/auth`) knows who is signed in. It uses the API's
[cookie mode](../api/README.md#browser-clients-the-refresh-token-cookie): the
refresh token is in an HttpOnly cookie, the access token only in memory. Never
put a token into storage, a URL or a log.

- **Features need not care about tokens.** The session interceptor waits for the
  session to be restored, adds the token to API requests only, and after a 401
  refreshes and repeats the request once. A second 401 goes to the feature.
- **`session.user()`** is the signed-in user or `null`. Drop user-specific state
  when it changes: the user may have signed out in another tab.
- **Guards** (`core/auth/guards.ts`): `canActivate: [signedInOnly]` sends guests to
  the login and back afterwards, `[guestOnly]` is for login and registration. They
  are for usability only; the API decides what is allowed.
- **Return URLs** come from the address bar. Pass them through `safeReturnUrl`.

All tabs share one session, and a refresh replaces the access token of every tab.
So anything that changes the cookie belongs into `Session`, where it runs under a
lock (Web Locks) and tells the other tabs (`BroadcastChannel`). A request that
refreshes outside of it can sign the user out, because the API takes a refresh token
used twice for a stolen one. Browsers offer locks only over HTTPS and on
`localhost`.

### The generated client

`src/app/core/api/generated` is generated from the OpenAPI document of the API with
[ng-openapi-gen](https://github.com/cyclosproject/ng-openapi-gen): one function per
route and one interface per schema. It is committed, so the client builds without
the API. **Never edit it by hand**; lint and formatting skip it.

A call passes the function of the route to `Api`. Parameters and response are typed:

```ts
import { Api } from '../../core/api/generated/api';
import { postsFindAll } from '../../core/api/generated/fn/posts/posts-find-all';

private readonly api = inject(Api);

const page = await this.api.invoke(postsFindAll, { sort: 'top', time: 'week' });
page.items; // PostResponse[]
```

- **Finding a function:** `GET /posts` has the operation ID `Posts_findAll` in the API
  documentation, so it is `postsFindAll` in `fn/posts/posts-find-all.ts`.
- **Types** come from `generated/models`.
- **No raw URLs.** Lint forbids `HttpClient` in `features`, `layout` and `shared`.
  Code that several features need around a call belongs in `core`.
- **Bundle size:** only imported functions are part of the build. That is why no file
  exports all of them: the bundler could not drop the unused ones.

**After a change to the API,** run `npm run api:generate` and commit the result with
it. The "API client" workflow fails otherwise. If a type is wrong or imprecise, fix
the OpenAPI decorators in `apps/api`, not the generated code.

We chose ng-openapi-gen over two alternatives, compared on the real document
(224 routes):

| Generator | Result |
| --- | --- |
| ng-openapi-gen | Small readable files on top of `HttpClient`, so interceptors and testing tools work. No runtime dependency |
| openapi-typescript | Types only, in one file of 21,000 lines. Every URL and request would still be written by hand |
| @hey-api/openapi-ts | Brings its own client layer on top of `HttpClient`, all routes in one file, still below version 1 |

### Errors

Every failed API call throws an `ApiError` (`core/errors`). Its `failure.kind`
says what happened; nothing else in the app looks at status codes or bodies.

| `kind` | From | Who reacts |
| --- | --- | --- |
| `unauthenticated` | 401 | the session interceptor refreshes first; if that fails, the session ends |
| `restricted` | 403 with `type` | globally: a notice on every page, linking to `/account/restricted` |
| `email-unverified` | 403 with `reason: email_unverified` | globally: a notice linking to `/account/confirm-email` |
| `forbidden` | any other 403, including a ban from one community | the feature |
| `validation`, `conflict`, `not-found` | 400; 409; 404 and 410 | the feature |
| `rate-limited` | 429 | the feature; the text says how long to wait |
| `network`, `server`, `unexpected` | no answer; 5xx; anything else | the feature |

- The global cases are thrown as well, so that the feature can leave its loading
  state. They do not redirect: the user would lose what they were writing.
- `describeError(error)` gives the text for the user. Show it with
  `<app-error-state>` (`shared/states`), which screen readers announce. Never show
  text from the server: `messages` and `details` are for the code.
- Nothing is repeated automatically, except once after a 401 (see
  [Session](#session)). Any other retry is a click by the user.
- `shared/states` also has `<app-loading-state>` and `<app-empty-state>`.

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
  features/  home, not-found, auth, account, feed, communities, posts,
             notifications, modmail, moderation, admin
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
