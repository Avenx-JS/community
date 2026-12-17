import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { provideApi } from './core/api/provide-api';
import { AccountNotices } from './core/errors/account-notices';

describe('App', () => {
  async function open(url: string): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideRouter(routes), provideApi()] });
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl(url);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it.each(['/', '/does-not-exist'])('shows the way out of a restriction at %s', async (url) => {
    const page = await open(url);
    // There before the notice, or screen readers would not announce it.
    const region = page.querySelector('app-account-notice [role=alert]')!;
    expect(region.textContent.trim()).toBe('');

    const notices = TestBed.inject(AccountNotices);
    notices.report({ kind: 'email-unverified' });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(region.querySelector('a')?.getAttribute('href')).toBe('/account/confirm-email');

    notices.setRestriction({ type: 'ban', expiresAt: null, id: null });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(region.textContent).toContain('Your account is banned.');
    expect(region.querySelector('a')?.getAttribute('href')).toBe('/account/restricted');
  });

  it.each([
    ['/account/restricted', 'Restricted account'],
    ['/account/confirm-email', 'Confirm your email address'],
  ])('opens %s', async (url, heading) => {
    const page = await open(url);
    expect(page.querySelector('h1')?.textContent).toBe(heading);
    expect(TestBed.inject(Title).getTitle()).toBe(`${heading} | Avenx.js Community`);
  });

  it('shows the home page at /', async () => {
    const page = await open('/');

    expect(page.querySelector('h1')?.textContent).toBe('Avenx.js Community');
    expect(TestBed.inject(Title).getTitle()).toBe('Avenx.js Community');
  });

  it.each(['/does-not-exist', '/does/not/exist'])('shows the not-found page at %s', async (url) => {
    const page = await open(url);

    expect(page.querySelector('h1')?.textContent).toBe('Page not found');
    expect(page.querySelector('a')?.getAttribute('href')).toBe('/');
    expect(TestBed.inject(Title).getTitle()).toBe('Page not found | Avenx.js Community');
    expect(TestBed.inject(Router).url).toBe(url);
  });
});
