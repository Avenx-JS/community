import { Component, DestroyRef, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
  MAT_SNACK_BAR_DATA,
  MatSnackBarAction,
  MatSnackBarActions,
  MatSnackBarLabel,
  MatSnackBarRef,
} from '@angular/material/snack-bar';

const VISIBLE_MS = 8_000;

/** The content of a snack bar. Unlike that of Material, it waits while the user reads or reaches for it. */
@Component({
  selector: 'app-toast',
  imports: [MatButton, MatSnackBarAction, MatSnackBarActions, MatSnackBarLabel],
  template: `
    <span matSnackBarLabel>{{ message }}</span>
    <span matSnackBarActions>
      <button matButton matSnackBarAction type="button" (click)="snackBar.dismiss()">
        Dismiss
      </button>
    </span>
  `,
  host: {
    '(mouseenter)': 'hold()',
    '(mouseleave)': 'start()',
    '(focusin)': 'hold()',
    '(focusout)': 'start()',
  },
  styles: `
    :host {
      display: flex;
    }
  `,
})
export class Toast {
  protected readonly message = inject<string>(MAT_SNACK_BAR_DATA);
  protected readonly snackBar = inject<MatSnackBarRef<Toast>>(MatSnackBarRef);
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.start();
    inject(DestroyRef).onDestroy(() => this.hold());
  }

  protected hold(): void {
    clearTimeout(this.timer);
  }

  /** Gives it the full time again. */
  protected start(): void {
    this.hold();
    this.timer = setTimeout(() => this.snackBar.dismiss(), VISIBLE_MS);
  }
}
