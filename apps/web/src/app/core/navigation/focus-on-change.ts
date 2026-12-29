import { effect, ElementRef, untracked } from '@angular/core';

/**
 * Moves the focus to `heading` when `key` changes, such as the number of the
 * page: the link that was used disappears while the next page loads, and would
 * take the focus with it. Call it in the constructor of a page.
 */
export function focusOnChange(
  key: () => string | number,
  heading: () => ElementRef<HTMLElement> | undefined,
): void {
  let shown: string | number | null = null;
  effect(() => {
    const current = key();
    const element = untracked(heading)?.nativeElement;
    if (shown !== null && shown !== current && element) {
      element.tabIndex = -1;
      // The router scrolls.
      element.focus({ preventScroll: true });
    }
    shown = current;
  });
}
