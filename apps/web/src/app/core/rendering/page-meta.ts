import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injectable,
  signal,
  Signal,
} from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { injectRenderContext } from './render-context';

const SITE_NAME = 'Avenx.js Community';

/** What search engines and link previews read about a page. */
export interface PageDescription {
  /** Without the name of the site. Left out, the title of the route stays. */
  title?: string;
  /** Plain text. Never of NSFW, private or removed content. */
  description?: string;
  /**
   * The canonical address, as a path with the query that selects the content.
   * Only with it may the page be indexed; the server route (app.routes.server.ts)
   * must allow it as well.
   */
  indexedAs?: string;
}

/**
 * Keeps the head of the document in step with the open page. A page says more
 * than its title with `describePage`; without it the page is `noindex`.
 */
@Injectable({ providedIn: 'root' })
export class PageMeta {
  private readonly document = inject(DOCUMENT);
  private readonly titleTag = inject(Title);
  private readonly meta = inject(Meta);
  private readonly origin = injectRenderContext()?.publicOrigin ?? this.document.location.origin;

  private readonly page = signal<Signal<PageDescription> | null>(null);
  /** The title of the open route. */
  readonly routeTitle = signal<string | undefined>(undefined);

  private readonly current = computed(() => {
    const page = this.page()?.() ?? {};
    return {
      title: page.title ? `${page.title} | ${SITE_NAME}` : (this.routeTitle() ?? SITE_NAME),
      previewTitle: page.title ?? this.routeTitle() ?? SITE_NAME,
      description: page.description ?? null,
      url: page.indexedAs === undefined ? null : this.origin + page.indexedAs,
    };
  });

  constructor() {
    effect(() => {
      const { title, previewTitle, description, url } = this.current();
      this.titleTag.setTitle(title);
      this.set('name', 'robots', url ? null : 'noindex');
      this.set('name', 'description', description);
      this.set('property', 'og:site_name', SITE_NAME);
      this.set('property', 'og:type', 'website');
      this.set('property', 'og:title', previewTitle);
      this.set('property', 'og:description', description);
      this.set('property', 'og:url', url);
      this.set('name', 'twitter:card', 'summary');
      this.setCanonical(url);
    });
  }

  show(page: Signal<PageDescription>): void {
    this.page.set(page);
  }

  /** Does nothing if another page has taken over already. */
  hide(page: Signal<PageDescription>): void {
    this.page.update((current) => (current === page ? null : current));
  }

  private set(attribute: 'name' | 'property', key: string, content: string | null): void {
    if (content === null) {
      this.meta.removeTag(`${attribute}="${key}"`);
    } else {
      this.meta.updateTag({ [attribute]: key, content });
    }
  }

  private setCanonical(url: string | null): void {
    let link = this.document.head.querySelector('link[rel="canonical"]');
    if (url === null) {
      link?.remove();
      return;
    }
    if (!link) {
      link = this.document.createElement('link');
      link.setAttribute('rel', 'canonical');
      // Not `append`, which the DOM on the server does not have.
      this.document.head.appendChild(link);
    }
    link.setAttribute('href', url);
  }
}

/**
 * Describes the page for as long as it is open. Call it in the constructor of
 * the page; signals read in `description` keep it up to date.
 */
export function describePage(description: () => PageDescription): void {
  const meta = inject(PageMeta);
  const page = computed(description);
  meta.show(page);
  inject(DestroyRef).onDestroy(() => meta.hide(page));
}

/** Takes the title of the route as the default for `PageMeta`. */
@Injectable({ providedIn: 'root' })
export class PageTitleStrategy extends TitleStrategy {
  private readonly meta = inject(PageMeta);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.meta.routeTitle.set(this.buildTitle(snapshot));
  }
}
