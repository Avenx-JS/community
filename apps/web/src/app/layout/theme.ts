import { DOCUMENT, inject, Injectable, signal } from '@angular/core';

export type ThemeChoice = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'theme';

/**
 * The theme of this browser. `data-theme` on the root element overrides the
 * system setting (styles/_tokens.scss); public/theme.js sets it on page load.
 */
@Injectable({ providedIn: 'root' })
export class Theme {
  private readonly document = inject(DOCUMENT);
  private readonly root = this.document.documentElement;
  private readonly state = signal<ThemeChoice>(toChoice(this.root.dataset['theme']));

  readonly choice = this.state.asReadonly();

  choose(value: string): void {
    const choice = toChoice(value);
    this.state.set(choice);
    if (choice === 'system') {
      delete this.root.dataset['theme'];
    } else {
      this.root.dataset['theme'] = choice;
    }
    try {
      const storage = this.document.defaultView?.localStorage;
      if (choice === 'system') {
        storage?.removeItem(STORAGE_KEY);
      } else {
        storage?.setItem(STORAGE_KEY, choice);
      }
    } catch {
      // Storage is blocked: the choice lasts until the page is reloaded.
    }
  }
}

function toChoice(value: string | undefined): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'system';
}
