# Web client

The web client of the Avenx.js community platform: Angular 21 with standalone
components, SCSS and [Vitest](https://vitest.dev/). It talks to the REST API in
[`apps/api`](../api/README.md).

## Commands

Run them from `apps/web`, after `npm install`.

| Command | What it does |
| --- | --- |
| `npm start` | Development server on `http://localhost:4200/`, reloads on changes |
| `npm run build` | Production build into `dist/` |
| `npm test` | Unit tests; watches for changes in a terminal |
| `npm test -- --watch=false` | Unit tests, one run |
| `npm run lint` | ESLint with Prettier; `npm run lint -- --fix` fixes what it can |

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
