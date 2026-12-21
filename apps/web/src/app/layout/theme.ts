import { DOCUMENT, inject, Injectable, signal } from '@angular/core';

export type ThemeChoice = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'theme';
// Not through `dataset`, which the DOM on the server does not have.
const ATTRIBUTE = 'data-theme';

/**
 * The theme of this browser. `data-theme` on the root element overrides the
 * system setting (styles/_tokens.scss); public/theme.js sets it on page load.
 */
@Injectable({ providedIn: 'root' })
export class Theme {
  private readonly document = inject(DOCUMENT);
  private readonly root = this.document.documentElement;
  private readonly state = signal<ThemeChoice>(toChoice(this.root.getAttribute(ATTRIBUTE)));

  readonly choice = this.state.asReadonly();

  choose(value: string): void {
    const choice = toChoice(value);
    this.state.set(choice);
    if (choice === 'system') {
      this.root.removeAttribute(ATTRIBUTE);
    } else {
      this.root.setAttribute(ATTRIBUTE, choice);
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

function toChoice(value: string | null): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'system';
}
