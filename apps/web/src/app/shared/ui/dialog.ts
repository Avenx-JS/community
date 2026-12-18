import {
  afterRenderEffect,
  Component,
  ElementRef,
  inject,
  InjectionToken,
  input,
  model,
  viewChild,
} from '@angular/core';
import { Button } from './button';

// Per application, not per module: the server renders all pages with the same
// modules, and a page must not depend on those before it.
const NEXT_ID = new InjectionToken<() => number>('next dialog ID', {
  factory: () => {
    let count = 0;
    return () => ++count;
  },
});

/**
 * A modal dialog. The native element keeps the focus inside, closes on Escape
 * and gives the focus back to where it was.
 *
 *     <app-dialog heading="Delete this post?" [(open)]="deleting">
 *       <p>This cannot be undone.</p>
 *       <button dialogAction appButton type="button" (click)="deleting.set(false)">Cancel</button>
 *       <button dialogAction appButton type="button" variant="danger" (click)="delete()">Delete</button>
 *     </app-dialog>
 *
 * Keep it in the page and change `open`: inside an `@if` it would disappear
 * without giving the focus back. Show errors inside, as the rest of the page is
 * out of reach. A click beside it does not close it, or typed text would be lost.
 */
@Component({
  selector: 'app-dialog',
  imports: [Button],
  template: `
    <dialog #dialog [attr.aria-labelledby]="headingId" (close)="open.set(false)">
      <header>
        <h2 #title tabindex="-1" [id]="headingId">{{ heading() }}</h2>
        <button
          appButton
          type="button"
          variant="quiet"
          aria-label="Close"
          (click)="open.set(false)"
        >
          <span aria-hidden="true">✕</span>
        </button>
      </header>
      <div class="stack"><ng-content /></div>
      <footer><ng-content select="[dialogAction]" /></footer>
    </dialog>
  `,
  styles: `
    dialog {
      inline-size: min(32rem, 100% - 2 * var(--space-4));
      max-block-size: calc(100% - 2 * var(--space-4));
      margin: auto;
      padding: var(--space-6);
      overflow: auto;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-md);
      background: var(--color-surface);
      box-shadow: var(--shadow-raised);
      color: var(--color-text);
    }
    dialog::backdrop {
      background: var(--color-backdrop);
    }
    header {
      display: flex;
      align-items: start;
      justify-content: space-between;
      gap: var(--space-4);
      margin-block-end: var(--space-4);
    }
    h2 {
      min-inline-size: 0;
      padding-block: var(--space-2);
    }
    footer {
      display: flex;
      flex-wrap: wrap;
      justify-content: end;
      gap: var(--space-3);
      margin-block-start: var(--space-6);
    }
    footer:empty {
      display: none;
    }
  `,
})
export class Dialog {
  readonly heading = input.required<string>();
  readonly open = model(false);

  protected readonly headingId = `dialog-${inject(NEXT_ID)()}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  constructor() {
    afterRenderEffect(() => {
      const dialog = this.dialog().nativeElement;
      if (this.open() && !dialog.open) {
        dialog.showModal();
        // Otherwise the focus starts on the close button.
        this.title().nativeElement.focus();
      } else if (!this.open() && dialog.open) {
        dialog.close();
      }
    });
  }
}
