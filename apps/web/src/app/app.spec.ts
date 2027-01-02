import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { provideApi } from './core/api/provide-api';
import { Session } from './core/auth/session';
import { AccountNotices } from './core/errors/account-notices';

describe('App', () => {
  async function open(url: string, username?: string): Promise<HTMLElement> {
    const session = {
      user: signal(username ? { id: 'u-1', username } : null),
      settled: signal(true),
      presumedGuest: signal(false),
      restoreError: signal(null),
      restored: () => Promise.resolve(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideApi(),
        provideHttpClientTesting(),
        { provide: Session, useValue: session },
      ],
    });
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl(url);
    // The home page lists posts: answer, or whenStable would wait for it. Not with a
    // total of 0, after which it would ask for the subscriptions.
    await new Promise((resolve) => setTimeout(resolve));
    for (const request of TestBed.inject(HttpTestingController).match(() => true)) {
      request.flush({ items: [], total: 1, page: 1, limit: 20, sort: 'new' });
    }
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
    ['/moderation', 'Moderation'],
    ['/admin', 'Administration'],
  ])('opens %s', async (url, heading) => {
    const page = await open(url, 'sam');
    expect(page.querySelector('h1')?.textContent).toBe(heading);
    expect(TestBed.inject(Title).getTitle()).toBe(`${heading} | Avenx.js Community`);
  });

  it.each([
    ['/privacy', 'Privacy policy'],
    ['/terms', 'Terms of use'],
  ])('opens %s without an account, from the footer of every page', async (url, heading) => {
    const start = await open('/does-not-exist');
    expect(start.querySelector(`footer a[href="${url}"]`)?.textContent).toBe(heading);
    TestBed.resetTestingModule();
    const page = await open(url);
    expect(page.querySelector('h1')?.textContent).toBe(heading);
    expect(TestBed.inject(Title).getTitle()).toBe(`${heading} | Avenx.js Community`);
  });

  it('offers signing in and out on every page', async () => {
    const guest = await open('/does-not-exist');
    expect(guest.querySelector('[aria-label=Account] a')?.getAttribute('href')).toBe(
      '/auth/login?returnUrl=%2Fdoes-not-exist',
    );
    TestBed.resetTestingModule();
    const user = await open('/', 'sam');
    const account = user.querySelector('[aria-label=Account]')!;
    const menu = account.querySelector('button')!;
    expect(menu.getAttribute('aria-label')).toBe('Account of sam');
    menu.click();
    await TestBed.inject(ApplicationRef).whenStable();
    const items = [...document.querySelectorAll('[role=menu] [role=menuitem]')];
    expect(items.map((item) => item.textContent.trim())).toEqual(['sam', 'Sign out']);
    expect(items[0].getAttribute('href')).toBe('/users/sam');
    expect(account.querySelector('a[href^="/auth/"]')).toBeNull();
  });

  it('shows the home page at /', async () => {
    const page = await open('/');

    expect(page.querySelector('h1')?.textContent).toBe('Posts');
    expect(TestBed.inject(Title).getTitle()).toBe('Avenx.js Community');
  });

  it.each(['/does-not-exist', '/does/not/exist'])('shows the not-found page at %s', async (url) => {
    const page = await open(url);

    expect(page.querySelector('h1')?.textContent).toBe('Page not found');
    expect(page.querySelector('main a')?.getAttribute('href')).toBe('/');
    expect(TestBed.inject(Title).getTitle()).toBe('Page not found | Avenx.js Community');
    expect(TestBed.inject(Router).url).toBe(url);
  });
});
