import { inject, Injectable } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Toast } from './toast';

/**
 * Short confirmations, such as "Post saved.", which disappear by themselves and
 * survive navigation. A new one takes the place of the last. Not for errors or
 * anything the user has to act on: use `<app-error-state>` next to the action
 * for those.
 */
@Injectable({ providedIn: 'root' })
export class Toasts {
  private readonly snackBar = inject(MatSnackBar);

  show(message: string): void {
    this.snackBar.openFromComponent(Toast, { data: message, politeness: 'polite' });
  }
}
