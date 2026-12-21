import { afterNextRender, effect, inject, Injector } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ViewportScroller } from '@angular/common';
import { Router, Scroll } from '@angular/router';

/**
 * Scrolls back to where the user was after "Back", once `ready` is true. The
 * router does it as well, but before the content has loaded, so the page is
 * still too short. Call it in the constructor of a page that loads its content.
 */
export function restoreScroll(ready: () => boolean): void {
  const scroller = inject(ViewportScroller);
  const injector = inject(Injector);
  let position: [number, number] | null = null;
  inject(Router)
    .events.pipe(takeUntilDestroyed())
    .subscribe((event) => {
      if (event instanceof Scroll) {
        position = event.position;
      }
    });
  effect(() => {
    if (ready() && position) {
      const target = position;
      position = null;
      afterNextRender(() => scroller.scrollToPosition(target), { injector });
    }
  });
}
