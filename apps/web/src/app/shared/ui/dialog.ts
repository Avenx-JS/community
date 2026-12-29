import {
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  model,
  TemplateRef,
  untracked,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import {
  MatDialog,
  MatDialogActions,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { Icon } from './icon';

/**
 * A Material dialog that is written where it belongs in the page. It keeps the
 * focus inside, closes on Escape and gives the focus back to where it was.
 *
 *     <app-dialog heading="Delete this post?" [(open)]="deleting">
 *       <p>This cannot be undone.</p>
 *       <button dialogAction matButton type="button" (click)="deleting.set(false)">Cancel</button>
 *       <button dialogAction matButton="filled" class="danger" type="button" (click)="delete()">Delete</button>
 *     </app-dialog>
 *
 * Show errors inside, as the rest of the page is out of reach. A click beside it
 * does not close it, or typed text would be lost.
 */
@Component({
  selector: 'app-dialog',
  imports: [Icon, MatDialogActions, MatDialogContent, MatDialogTitle, MatIconButton],
  template: `
    <ng-template #content>
      <header>
        <h2 mat-dialog-title tabindex="-1">{{ heading() }}</h2>
        <button matIconButton type="button" aria-label="Close" (click)="open.set(false)">
          <app-icon name="close" />
        </button>
      </header>
      <mat-dialog-content class="stack"><ng-content /></mat-dialog-content>
      <mat-dialog-actions align="end"><ng-content select="[dialogAction]" /></mat-dialog-actions>
    </ng-template>
  `,
  // The host is empty: the dialog opens in an overlay.
  styles: `
    :host {
      display: none;
    }
    header {
      display: flex;
      align-items: start;
      justify-content: space-between;
      padding-block-start: var(--space-3);
      padding-inline-end: var(--space-3);
    }
    h2 {
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }
    mat-dialog-actions {
      gap: var(--space-2);
      padding: var(--space-4) var(--space-6) var(--space-6);
    }
  `,
})
export class Dialog {
  readonly heading = input.required<string>();
  readonly open = model(false);

  private readonly dialogs = inject(MatDialog);
  private readonly container = inject(ViewContainerRef);
  private readonly content = viewChild.required<TemplateRef<unknown>>('content');
  private shown: MatDialogRef<unknown> | null = null;

  constructor() {
    effect(() => {
      const open = this.open();
      const content = this.content();
      untracked(() => {
        if (open && !this.shown) {
          this.show(content);
        } else if (!open) {
          this.shown?.close();
        }
      });
    });
    inject(DestroyRef).onDestroy(() => this.shown?.close());
  }

  private show(content: TemplateRef<unknown>): void {
    const shown = this.dialogs.open(content, {
      viewContainerRef: this.container,
      // Otherwise the focus starts on the close button.
      autoFocus: 'first-heading',
      // Escape is handled below; a click beside the dialog does nothing.
      disableClose: true,
      width: '34rem',
      maxWidth: 'calc(100vw - 2rem)',
    });
    this.shown = shown;
    shown.keydownEvents().subscribe((event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.open.set(false);
      }
    });
    shown.beforeClosed().subscribe(() => {
      if (this.shown === shown) {
        this.shown = null;
      }
    });
  }
}
