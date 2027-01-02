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
| `npm run e2e` | The [end-to-end tests](#end-to-end-tests) in a browser; needs a MySQL server |
| `npm run e2e:deployment` | The [deployment test](#deployment-test) of the production build; needs MySQL and Docker |
| `npm run api:generate` | Regenerates the [API client](#the-generated-client); needs `npm install` in `apps/api`, but no database |

## Talking to the API

The base URL of the API is `/api`, relative, in development and production
alike: `GET /posts/:id` in the API documentation is `/api/posts/:id` here. Never
write a host into the client.

- In development, `proxy.conf.json` forwards `/api/...` to the API on
  `http://127.0.0.1:3000` and strips the prefix.
- In production, nginx does the same and sends every other path to the client
  (see [Deployment](../../README.md#deployment)).
- While a page is rendered on the server, `InternalApiBackend` (`core/rendering`)
  sends the request to the internal address of the API instead. Features do not
  notice.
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
- **`Account`** has the profile, and whether the user is an administrator
  (`isAdmin()`) or creates or moderates a community (`moderates()`). The platform
  role `moderator` grants nothing in the API, so it does not count. Use this to
  decide what to show, not what is allowed.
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

### Community rules

A community can publish rules. Until a user has accepted the current version, the API
refuses votes, comments, posts and joining with a `403`
(`reason: community_rules_not_accepted`). Wrap every such request in
`RulesConsent.run` (`core/rules`):

```ts
await this.rules.run(() => this.api.invoke(postsAddComment, params));
```

After that refusal it opens a dialog with the rules, and repeats the request once the
user has accepted them. If they do not, `run` throws the refusal like any other error.
Withdrawing a vote, deleting, editing and reporting need no acceptance. The dialog
accepts the version it shows; if a newer one exists, it shows that one first.

### Privacy policy and terms

`features/legal` has both pages, linked in the footer and at the registration. They
describe what the code does, as recorded in
[Personal data](../../docs/personal-data.md): change both when you store, show or send
something new about a person. What only the maintainers know is in `legal-details.ts`. As
long as a value is `null`, the pages mark the gap, say that they are a draft and stay out
of search engines.

### Content Security Policy

nginx serves the client with a policy that allows scripts, styles, images and
requests from its own origin only, and no inline scripts. The development server
does not set it, so check a production build behind nginx when you add an
external resource, or run the [deployment test](#deployment-test). The policy is in
`deploy/nginx/web-headers.conf`. Inlining critical CSS is off in `angular.json` because it
relies on an inline event handler, which the policy blocks. For the same reason
the script that applies the theme is a file, `public/theme.js`.

## Design

We use [Angular Material](https://material.angular.dev/) with our own theme on top.
[Components of the web client](../../docs/architecture/web-components.md)
has the reasons.

### Tokens and themes

`src/styles/_theme.scss` sets the colours, typography and shapes of Material, and the
few places where we differ from it. Material emits them as CSS custom properties.
**Components use these only**, never a colour value: `color: var(--mat-sys-on-surface-variant)`.
`_tokens.scss` adds what Material has no name for: spacing (`--space-*`), the sizes of
the frame and some colours (`--app-*`).

- Change the look of a Material component with its `mat.*-overrides` mixin in
  `_theme.scss`, not with CSS on its inner classes, which may change in any version.
- `_theme-colors.scss` is generated: `ng generate @angular/material:theme-color`.
- The font (Figtree) comes with the build from `@fontsource-variable/figtree`, because
  the Content Security Policy allows no other origin.
- The theme follows the system. The user can override it in the header, which sets
  `data-theme` on `<html>` and is remembered in the browser.
- A new colour gets a value in both themes. It needs a contrast of 4.5:1 for text and
  3:1 for controls.
- Sizes are in `rem`, so that the font size set in the browser applies.

### Pages

The shell (`layout/shell.ts`) surrounds every page with the header, the notices and
`<main>`.

- A page has one `<h1>` in its static template and no `<main>`. After navigation the
  shell moves the focus to the heading, so that screen readers announce the page.
- `stack` (even distance between children) and `narrow-page` (forms, short texts) are
  classes for the host: `host: { class: 'narrow-page stack' }`.
- A feature adds its navigation entry in `layout/navigation.ts`, together with its first
  page.
- Every page works from a width of 320 px.
- What a page shows by choice (sort, source, page) lives in the query parameters,
  which reach the page as inputs (`withComponentInputBinding`). Reload, a shared
  link and Back then show the same view. `<app-choice-links>` and `<app-pager>`
  write them; the page treats an unknown value as the default.
- A page with a form extends `SubmitForm` (`core/forms`), which checks the fields,
  sends once at a time and shows the failure.
- What users wrote is rendered by interpolation, as text: never `[innerHTML]`. A
  link from a user opens only if it starts with `http://` or `https://`, with
  `rel="nofollow ugc noopener noreferrer"`.

### Shared components

Take buttons, cards, menus and progress bars from Material directly: `matButton="filled"`
for the main action, `outlined`, `tonal` or plain `matButton` for others, and the class
`danger` for what destroys something. For the rest there is:

| Component | For |
| --- | --- |
| `<app-text-field>` | A Material form field with label, hint and error; `rows` makes it a text area |
| `<app-dialog>` | A Material dialog, written in the template of its page and opened with `[(open)]` |
| `<app-avatar>` | The picture of a user or community; `MediaUrls` (`core/api`) gives the address. Without one, the first letter on a colour made from the name |
| `<app-loading-state>` with `<app-skeleton>` inside | Content that is loading |
| `<app-empty-state>`, `<app-error-state>` | An empty list; a failure |
| `<app-badge>` | A short label; `tone` is `neutral`, `accent`, `danger` or `warning` |
| `<app-icon>` | A Material Symbols icon (Apache 2.0) in the text colour, always decorative; `filled` for a chosen state. Add a name by copying its paths from `@material-symbols/svg-400`, not by installing an icon font. In a Material button it needs `matButtonIcon`, in a menu `matMenuItemIcon` |
| `<app-byline>` | Author and time of a post or comment; "deleted user" without an author |
| `<app-post-labels>` | The badges of a post (removed, NSFW, spoiler, pinned, locked, flair); `isCovered()` says whether its content stays hidden until asked for |
| `<app-choice-links>` | Links that set one query parameter, the current one marked |
| `<app-pager>` | Previous and next page, on the `page` query parameter |
| `<app-vote-buttons>` (`core/votes`) | Thumbs up and down on a post or comment, each with its own count (`1.2K`, the exact number for screen readers): shown at once, taken back if the API refuses |
| `<app-post-card>` (`core/posts`) | A post in a list; `post-order.ts` next to it has the orders of such a list and reads them from the query |

`inject(Toasts).show('Post saved.')` (`core/toasts`) confirms something briefly, in a Material snack bar. Errors
belong next to the action instead, where they stay.

Add a component when a feature needs it, and check it with the keyboard, in both
themes and at 320 px.

## Rendering

Public pages are rendered on the server, always for a guest, and everything else in
the browser. The home page, the community directory and the communities come from the
server.
`src/app/app.routes.server.ts` lists the pages the server renders. A page that is not
listed there is rendered in the browser and sent with `X-Robots-Tag: noindex`.

**Code for both.** Services, the layout and every public page also run in Node, where
`window`, `document` and storage do not exist. Lint forbids these globals in
`src/app`. Use `afterNextRender` for what only the browser does, `inject(DOCUMENT)`
for the document, and `DOCUMENT.defaultView` for the window. The DOM on the server is
incomplete: `append` and `dataset`, for example, are missing. Keep no changing state in
a module variable: on the server all visitors share it. Put it into a service.

**Title, description and indexing.** A page describes itself in its constructor:

```ts
describePage(() => ({
  title: this.post().title,
  description: this.summary(),
  indexedAs: `/posts/${this.post().id}`,
}));
```

`indexedAs` is the canonical address. Without it the page gets `noindex`, so leave it
out for NSFW, private and removed content, and keep such content out of `description`.
Without `title`, the `title` of the route is used.

**To render a page on the server:**

1. Add its path to `app.routes.server.ts` with `RenderMode.Server`, and call
   `describePage` with `indexedAs`.
2. Load what a guest sees while `session.presumedGuest()` is true, with `asGuest()` as
   the context of the request. The browser then takes the answer from the page instead
   of asking again.
3. Render the same thing first in the browser. A loading state, if only for a moment,
   makes Angular discard the HTML of the server. `features/home/home.ts` shows how.
4. Load again once the session is known and someone is signed in, and keep the old
   content until the new one is there: `keepShown` (`core/rendering`) does that.
5. If the page can be about something that does not exist, call `notFoundStatus`
   (`core/rendering`), so that the server answers `404`.

An API answer of `429` or `5xx` turns the page into a `503`, as does an error in a
component. The API being unreachable counts as well, so `npm start` without the API
answers `503`. `npm start` uses the API on `http://127.0.0.1:3000`;
`API_INTERNAL_URL` changes that.

[Rendering of the web client](../../docs/architecture/web-rendering.md) has the
reasons, the list of pages and the rules for private and removed content.

## End-to-end tests

`npm run e2e` runs [Playwright](https://playwright.dev/) in Chromium against the
real API and a MySQL database: from reading as a guest to a published comment, and
from finding a community to joining and creating one
(`e2e/flow.e2e.ts`). Playwright starts both servers itself, keeps a trace and a
screenshot of every failure, and runs the same way locally and in CI
(`.github/workflows/e2e.yml`, on every pull request that changes `apps/web`,
`apps/api` or `data`).

It needs `npm install` in `apps/api` as well, `npx playwright install chromium` once,
and a MySQL 8 server whose user may create and drop databases, given as for the API:
`MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER` and `MYSQL_PASSWORD` (default
`root` without a password on `127.0.0.1:3306`). A run:

1. builds the API and rebuilds the database `community_e2e` from
   `data/community.sql` and the migrations (`e2e/support/prepare-database.ts`).
   Another name can be set with `E2E_MYSQL_DATABASE`; it must end in `_e2e`,
   because the run drops it;
2. starts the API on port 3100 and `ng serve` on port 4300, which proxies `/api`
   there (`e2e/proxy.conf.json`), so that both run beside the development servers;
3. creates three accounts, a community with a rule, a post and a comment through the API
   (`e2e/support/seed.ts`). Only the email confirmation is set in the database;
4. runs the tests one after another: they share the database.

The API runs as configured for production, except for what `e2e/playwright.config.ts`
sets: no Redis, cookies over HTTP, and no 30-second wait between two comments.
Failures leave their report in `e2e/report` and `e2e/results`; CI keeps both as
the `e2e-report` artifact. `npx playwright show-trace <trace.zip>` replays one.

### Deployment test

`npm run e2e:deployment` builds the client and runs it behind the real nginx
configuration, with the containers `proxy` and `web` from `docker-compose.yml`
(`e2e/deployment.check.ts`). It checks what only this setup shows: pages without
JavaScript, the same page for every visitor, `noindex`, status codes, the Content
Security Policy, the takeover by the browser, and the platform without the rendering
process.

It needs what `npm run e2e` needs, Docker with Compose, and the free ports 3000 (the
API, where nginx expects it) and 8080. To test a platform that is already running with
the data of `e2e/support/seed.ts`, set `E2E_DEPLOYMENT_URL` to its address and
`E2E_STOP_RENDERER` to the command that stops its rendering process.

### Writing end-to-end tests

Find elements as a user would, by role, label and text, not by CSS classes. The
end-to-end test covers one flow across pages; everything else belongs in unit specs.

## Structure

```
src/app/
  core/      auth, API client, interceptors, guards, error handling
  layout/    shell, header, navigation, footer
  shared/    reusable UI components, pipes
  features/  home, not-found, auth, account, feed, communities, posts,
             notifications, modmail, moderation, admin, legal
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
