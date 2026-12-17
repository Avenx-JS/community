import { Injectable, signal } from '@angular/core';

export interface Toast {
  id: number;
  message: string;
}

const VISIBLE_MS = 8_000;

/**
 * Short confirmations, such as "Post saved.", which disappear by themselves and
 * survive navigation. Not for errors or anything the user has to act on: use
 * `<app-error-state>` next to the action for those.
 */
@Injectable({ providedIn: 'root' })
export class Toasts {
  private readonly state = signal<readonly Toast[]>([]);
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private held = false;
  private count = 0;

  readonly toasts = this.state.asReadonly();

  show(message: string): void {
    const id = ++this.count;
    this.state.update((toasts) => [...toasts, { id, message }]);
    if (!this.held) {
      this.startTimer(id);
    }
  }

  dismiss(id: number): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.state.update((toasts) => toasts.filter((toast) => toast.id !== id));
    if (this.state().length === 0) {
      // Nothing reports that the pointer or focus left a toast that is gone.
      this.held = false;
    }
  }

  /** Keeps all toasts while the user reads or reaches for them. */
  hold(): void {
    this.held = true;
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers.clear();
  }

  /** Gives them the full time again. */
  release(): void {
    if (this.held) {
      this.held = false;
      this.state().forEach(({ id }) => this.startTimer(id));
    }
  }

  private startTimer(id: number): void {
    this.timers.set(
      id,
      setTimeout(() => this.dismiss(id), VISIBLE_MS),
    );
  }
}
