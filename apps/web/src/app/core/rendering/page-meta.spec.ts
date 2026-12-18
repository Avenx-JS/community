import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, TitleStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describePage, PageTitleStrategy } from './page-meta';

const title = signal('A post');

@Component({ template: '' })
class Described {
  constructor() {
    describePage(() => ({ title: title(), description: 'Its text', indexedAs: '/posts/p-1' }));
  }
}

@Component({ template: '' })
class Plain {}

describe('PageMeta', () => {
  const content = (selector: string) =>
    document.head.querySelector(`meta[${selector}]`)?.getAttribute('content') ?? null;
  const canonical = () =>
    [...document.head.querySelectorAll('link[rel=canonical]')].map((link) =>
      link.getAttribute('href'),
    );

  beforeEach(() => {
    title.set('A post');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'described', component: Described },
          { path: 'plain', title: 'Sign in | Avenx.js Community', component: Plain },
        ]),
        { provide: TitleStrategy, useExisting: PageTitleStrategy },
      ],
    });
  });

  async function open(url: string) {
    const harness = await RouterTestingHarness.create(url);
    TestBed.tick();
    return harness;
  }

  it('describes an indexed page for search engines and previews', async () => {
    await open('/described');
    expect(document.title).toBe('A post | Avenx.js Community');
    expect(content('name=robots')).toBeNull();
    expect(content('name=description')).toBe('Its text');
    expect(content('property="og:title"')).toBe('A post');
    expect(content('property="og:url"')).toBe(`${location.origin}/posts/p-1`);
    expect(canonical()).toEqual([`${location.origin}/posts/p-1`]);

    title.set('Renamed');
    TestBed.tick();
    expect(document.title).toBe('Renamed | Avenx.js Community');
  });

  it('keeps a page without a description out of the index, with nothing left of the last', async () => {
    const harness = await open('/described');
    await harness.navigateByUrl('/plain');
    TestBed.tick();
    expect(document.title).toBe('Sign in | Avenx.js Community');
    expect(content('name=robots')).toBe('noindex');
    expect(content('name=description')).toBeNull();
    expect(content('property="og:description"')).toBeNull();
    expect(content('property="og:url"')).toBeNull();
    expect(canonical()).toEqual([]);
  });

  it('takes over from a page that is destroyed later', async () => {
    const harness = await open('/plain');
    await harness.navigateByUrl('/described');
    TestBed.tick();
    expect(document.title).toBe('A post | Avenx.js Community');
    expect(content('name=robots')).toBeNull();
  });
});
