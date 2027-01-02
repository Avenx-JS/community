# Rendering of the web client

**Status:** accepted, in use for the home page, the community directory and communities; post pages follow
**Date:** 2026-12-17
**Issue:** [#125](https://github.com/Avenx-JS/community/issues/125), setup in
[#134](https://github.com/Avenx-JS/community/issues/134)

## Decision

Public pages are rendered on the server, everything else in the browser. Angular
selects this per route (`RenderMode.Server` and `RenderMode.Client`).

The server renders **every page as a guest**. It never receives a cookie or a
token, so a response cannot contain one user's data.

## Why

- **Public posts and communities should be found.** Most of the content can be
  read without an account. Search engines and shared links are how people without
  one reach it.
- **Client rendering does not deliver that.** Many preview crawlers run no
  JavaScript, so every shared link would look the same, and indexing is less
  reliable.
- **Now is the cheapest time.** `apps/web` has two placeholder pages. Later,
  every use of `window`, storage or another browser-only API would have to be
  revisited.

The price is a Node process that has to be run, monitored and kept up to date.

### Alternatives

| Option | Why not |
| --- | --- |
| Client rendering only | Simplest to run, but no previews and unreliable indexing |
| Client rendering now, written to stay SSR-compatible | Saves the Node process for a while, but nothing proves the compatibility until a server runs the code |
| Prerendering at build time | Content changes all the time, and removed content would stay online until the next build |

## Which pages

| Page | Rendered | Indexed |
| --- | --- | --- |
| Home (public posts), community directory | Server | Yes |
| Community | Server | Public and restricted ones that are not NSFW |
| Post, with its first comments | Server | Yes, unless an exception below applies |
| Privacy policy, terms of use | Server | Once they are no longer drafts |
| User profile | Browser | No |
| Search, sign-in, settings, notifications, modmail, moderation, administration | Browser | No |
| Unknown path | Browser, with status `404` | No |

**A new page starts in the browser and is not indexed.** The fallback entry of
the server routes is `RenderMode.Client` with the header
`X-Robots-Tag: noindex`. Being indexed takes an explicit entry, so a forgotten
one cannot publish anything.

**Profiles stay out of search engines.** They are public, but indexing them would
make a person's whole activity searchable by name. The username still appears on
their posts and comments. `robots.txt` must not block profiles: a crawler has to
load a page to see its `noindex`.

## Rules

### Anonymous rendering

- nginx removes `Cookie` and `Authorization` before a request reaches the Node
  process. The refresh token cookie is limited to `/api/auth` and would not be
  sent to a page anyway.
- Session handling ([#128](https://github.com/Avenx-JS/community/issues/128))
  runs in the browser only. Route guards belong on browser-rendered pages.
- The server hands its API responses to the browser so that they are not fetched
  twice. They are a guest's view: `saved`, for example, is always `false`. Once
  the session is restored, the client loads caller-dependent data again with the
  token.

### Private, removed and NSFW content

The API decides what a guest may read. The server adds no visibility rules of its
own, and it shows nothing that the API refuses.

| Case | API answer to a guest | Server response |
| --- | --- | --- |
| Post removed, unknown, or in a private, suspended or deleted community | `404` | `404`, the same neutral page for all of them |
| Community unknown, suspended or deleted | `404` | `404`, the same neutral page |
| Private community | `200` with name and description, so that people can ask to join | `200`, `noindex`, no name or description in title and preview |
| Post or community marked NSFW, or a post in an NSFW community | `200` | `200`, `noindex`, no text or image in the preview |
| Post marked as spoiler | `200` | `200`, indexed, but only the title in the preview |
| Removed comment | Placeholder without text or author | The placeholder |

A member or moderator who opens such a `404` page gets the content in the browser
after the session is restored.

### No caching of pages

Rendered pages are sent with `Cache-Control: private, no-cache`, and neither nginx
nor a CDN stores them. Removing a post or making a community private therefore
takes effect on the next request, as it does in the API. Search engines drop a
page only when they visit it again. Caching for speed needs its own decision and
a way to invalidate pages.

### API errors

A `429` or `5xx` from the API becomes a `503` with `Retry-After`, never a `404`
or a `200` with an error text. Otherwise a short outage could remove pages from
the search index.

### Code

Code that runs during rendering must not touch `window`, `document`, storage or
other browser-only APIs. It uses `afterNextRender`, `isPlatformBrowser` or the
`DOCUMENT` token instead. ESLint enforces this.

## Operation

```
browser ── nginx ─┬─ /api/...            → API
                  ├─ files of the build  → static, from disk
                  └─ every other path    → Node process ── API (internal address)
```

This replaces the static `index.html` fallback of
[#123](https://github.com/Avenx-JS/community/issues/123). `/api`, the
notification stream, the caching of hashed files and the Content Security Policy
stay.

The process is `apps/web/src/server.ts`; its settings are in the
[README](../../README.md#deployment).

- **Client IP for rate limits.** The API allows 120 reads per IP and minute.
  Without further care, all rendered pages would share one IP and therefore one
  limit. nginx sets `X-Forwarded-For`, and the Node process passes it to the API
  **unchanged**, without adding itself. `TRUST_PROXY_HOPS` then has the same value
  on both ways to the API. Only nginx may reach the Node process, because anyone
  else could forge the header.
- **If the Node process fails,** nginx answers with the browser-rendered page
  (`index.csr.html`) and status `503`. The platform stays usable, and crawlers come
  back later. The process does the same itself when a rendering throws or takes too
  long: Angular would send the half-finished page with a `200`.
- **Content Security Policy.** `script-src` stays `'self'`. Event replay and
  incremental hydration stay off, because they need an inline script. The SSR build
  of Angular 21 has that script in its template, but leaves it out of a rendered page
  without event replay. The deployment test fails on any violation of the policy.
- **Security updates.** Advisories for Angular SSR now apply to us. They have
  included request forgery through the `Host` and `X-Forwarded-*` headers and denial
  of service in the router. Minimum versions: `@angular/router` 21.2.25 and
  `@angular/ssr` 21.2.23; `package.json` asks for newer ones.
- **Hosts.** `allowedHosts` has the host of `WEB_PUBLIC_URL` and nothing else.
- **Headers.** The process drops every request header except `Host`,
  `X-Forwarded-For` and `X-Forwarded-Proto`, so a page is the same for everyone even
  if nginx is configured wrongly.
- **Limits.** A request to the API has 5 seconds and a rendering 10. The process has
  a memory limit and a health check (`GET /_health`).

## Needed first

**The API did not say enough about a post.** `GET /posts/:id` returned only
`community_id` and `author_id`, and no route finds a community or a user by ID. The
server could neither show the two names nor see that the community is NSFW. Since
[#130](https://github.com/Avenx-JS/community/issues/130), every post response carries
`author_username`, `community_name` and `community_nsfw`, and every comment
`author_username`, so a post in an NSFW community can be kept out of the index.

## Effects on open issues

- **[#128](https://github.com/Avenx-JS/community/issues/128), sign-in:** restoring
  the session happens after hydration, in the browser.
- **[#129](https://github.com/Avenx-JS/community/issues/129), application shell:**
  the server renders the guest navigation and does not know a manually chosen theme.
  A small script file in `<head>` has to apply it before the first paint; an inline
  script is blocked.
- **[#130](https://github.com/Avenx-JS/community/issues/130), feed and post:** the
  home page arrives with public posts. For signed-in users the feed replaces them,
  without the layout jumping.

## When to reconsider

- Running the Node process costs more than search and previews bring.
- Rendering becomes too slow or expensive without a cache.
- The platform stops being public.
