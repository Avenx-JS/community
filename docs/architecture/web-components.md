# Components of the web client

**Status:** accepted
**Date:** 2026-12-29
**Replaces:** the decision of 2026-12-17 to build our own components
([#129](https://github.com/Avenx-JS/community/issues/129))

## Decision

We use [Angular Material](https://material.angular.dev/) and put our own theme on
top of it. In this order:

1. **The Material component**, with its tokens set in `src/styles/_theme.scss`.
2. **[Angular CDK](https://material.angular.dev/cdk/categories)**, for behaviour
   without a component.
3. **Our own component**, for what is specific to a community (votes, posts,
   avatars) or where Material does not fit. The navigation is one: it is a bar at
   the bottom on phones, a rail on tablets and a list on wide screens.

## Why

The first decision was for our own components, mainly because of the bundle size.
In practice the client looked unfinished, and every further component would have
cost design work that Material has already done.

| Criterion | Own components | Angular Material |
| --- | --- | --- |
| Look | Everything is ours to design | A complete, consistent base that a theme makes ours |
| Accessibility | Focus and keyboard handling partly on us | Tested; labels and contrast stay our job |
| Bundle size | Smaller | Larger, see below |
| Maintenance | More code of our own | Major versions can change markup and styles |

The price is the size of what loads at the start, measured with the production
build (Angular 21.2):

| Initial bundle | Raw | Transferred |
| --- | --- | --- |
| Own shell, theme and components (2026-12-17) | 319 kB | 92 kB |
| Angular Material, with all pages built so far (2026-12-29) | 603 kB | 162 kB |

Part of the difference are the features added in between. The budget in
`angular.json` now warns at 650 kB instead of 500 kB; the error stays at 1 MB.
Pages are rendered on the server, so their content shows before the scripts load.

## Consequences

- **Overrides go through the `mat.*-overrides` mixins.** CSS on the inner classes of
  Material breaks with updates; the few exceptions are in `src/styles/_base.scss`.
- **Update `@angular/material` and `@angular/cdk` together with Angular.**
- **Load heavy components with their feature**, not in the shell.
- A new component is still checked with the keyboard, in both themes and at a
  width of 320 px.
