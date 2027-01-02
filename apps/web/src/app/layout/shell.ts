import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { RulesConsent } from '../core/rules/rules-consent';
import { RulesDialog } from '../core/rules/rules-dialog';
import { AccountNotice } from './account-notice';
import { currentUrl } from './current-url';
import { Footer } from './footer';
import { Header } from './header';
import { Navigation } from './navigation';

/** What surrounds every page. Pages bring an `<h1>`, but no `<main>`. */
@Component({
  selector: 'app-shell',
  imports: [AccountNotice, Footer, Header, Navigation, RouterOutlet, RulesDialog],
  template: `
    <a class="skip" [href]="skipUrl()" (click)="skip($event)">Skip to content</a>
    <app-header />
    <div class="frame">
      <app-navigation />
      <div class="content">
        <app-account-notice />
        <main #main id="content" tabindex="-1">
          <router-outlet />
        </main>
        <app-footer />
      </div>
    </div>
    <!-- Most visits need no dialog. Once loaded, it stays. -->
    @defer (when consent.request() !== null) {
      <app-rules-dialog />
    }
  `,
  styles: `
    .skip {
      position: fixed;
      inset-block-start: var(--space-2);
      inset-inline-start: var(--space-2);
      z-index: 7;
      padding: var(--space-3) var(--space-4);
      border-radius: 12px;
      background: var(--mat-sys-surface);
      box-shadow: var(--mat-sys-level3);
    }
    .skip:not(:focus) {
      transform: translateY(-200%);
    }
    .content {
      min-inline-size: 0;
      padding-block-end: calc(var(--navigation-size) + env(safe-area-inset-bottom));
    }
    main {
      padding: var(--space-6) var(--space-4) var(--space-12);
      /* Below the top bar, when the skip link or a fragment leads here. */
      scroll-margin-block-start: var(--header-size);
    }
    @media (min-width: 40rem) {
      .frame {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
      }
      .content {
        padding-block-end: 0;
      }
    }
    @media (min-width: 64rem) {
      .frame {
        max-inline-size: 90rem;
        margin-inline: auto;
      }
      main {
        padding: var(--space-8) var(--space-8) var(--space-12);
      }
    }
  `,
})
export class Shell {
  private readonly injector = inject(Injector);
  protected readonly consent = inject(RulesConsent);
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  private readonly url = currentUrl();
  // With the path: "#content" alone would lead to the home page (<base href>).
  protected readonly skipUrl = computed(() => `${this.url().split('#')[0]}#content`);

  constructor() {
    // Without a page load nothing tells screen readers that the page changed,
    // and the focus would stay on a link that may be gone.
    let openPath: string | null = null;
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (!(event instanceof NavigationEnd)) {
          return;
        }
        const [path] = event.urlAfterRedirects.split(/[?#]/);
        // Not on the first page, for a filter or tab in the query, or if the
        // router scrolls to a fragment.
        const changed = openPath !== null && openPath !== path;
        openPath = path;
        if (changed && !event.urlAfterRedirects.includes('#')) {
          afterNextRender(() => this.focusPage(), { injector: this.injector });
        }
      });
  }

  protected skip(event: Event): void {
    event.preventDefault();
    const main = this.main().nativeElement;
    main.focus();
    main.scrollIntoView();
  }

  private focusPage(): void {
    const main = this.main().nativeElement;
    const heading = main.querySelector('h1');
    if (heading) {
      heading.tabIndex = -1;
    }
    // The router restores the scroll position.
    (heading ?? main).focus({ preventScroll: true });
  }
}
