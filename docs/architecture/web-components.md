# Components of the web client

**Status:** accepted
**Date:** 2026-12-17
**Issue:** [#129](https://github.com/Avenx-JS/community/issues/129)

## Decision

We build our own components, and take the behaviour from the first of these that
has it:

1. **The HTML element**, such as `<dialog>`, `<select>` or `<button>`.
2. **[Angular Aria](https://angular.dev/guide/aria/overview)**, for patterns HTML
   has no element for, such as a menu, tabs or a combobox.
3. **[Angular CDK](https://material.angular.dev/cdk/categories)**, for what is left,
   such as positioning an overlay or virtual scrolling.

Neither package is installed yet, because nothing needs it so far. The first
component that does adds it. We do not write keyboard handling for such a pattern
ourselves.

## Why

| Criterion | Own components | Angular Material |
| --- | --- | --- |
| Accessibility | The browser, Aria and the CDK provide focus and keyboard handling. Labels, contrast and the right choice of pattern are our job | Tested and complete |
| Design freedom | Full: our tokens are the only styles | Material Design. Anything beyond its theme tokens works against the library |
| Bundle size | Only what we use | Over the warning before the first feature, see below |
| Maintenance | We maintain a handful of small components | Less code of our own, but major versions can change markup and styles |

Bundle size decided it. Measured with the production build of this client
(Angular 21.2), everything loaded at the start; the budget warns at 500 kB:

| Initial bundle | Raw | Transferred |
| --- | --- | --- |
| Before this change | 287 kB | 84 kB |
| With the dialog of the CDK | 343 kB | 97 kB |
| With the menu of Angular Aria | 318 kB | 91 kB |
| With button, form field, dialog and snack bar of Angular Material | 566 kB | 137 kB |
| **With our shell, theme and components** | **319 kB** | **92 kB** |

The rows in between add only the named parts to the first one.

## Consequences

- **Accessibility is on us.** A new shared component is checked with the keyboard, in
  both themes and at a width of 320 px before it is merged.
- **Angular Aria is a developer preview in version 21**, so its API may change in an
  update. Use it only inside components in `shared`, never directly in a feature.
- **Complex widgets cost more.** A date picker or a rich text editor would be much
  work. Choose a single library for such a case, and load it with its feature.

## When to reconsider

- We need many complex widgets, for example for administration.
- Accessibility defects in our own components keep coming back.
