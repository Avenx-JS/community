import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Below every page: what has to be reachable from everywhere. */
@Component({
  selector: 'app-footer',
  imports: [RouterLink],
  template: `
    <footer>
      <nav aria-label="Legal">
        <a routerLink="/privacy">Privacy policy</a>
        <a routerLink="/terms">Terms of use</a>
      </nav>
    </footer>
  `,
  styles: `
    nav {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0 var(--space-6);
      padding: var(--space-3) var(--space-4);
      border-block-start: 1px solid var(--mat-sys-outline-variant);
      font-size: 0.875rem;
    }
    a {
      padding-block: var(--space-3);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class Footer {}
