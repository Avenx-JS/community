import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideApi } from '../../core/api/provide-api';
import { signedInOnly } from '../../core/auth/guards';
import { provideSession } from '../../core/auth/provide-session';
import { Session } from '../../core/auth/session';
import { Tabs } from '../../core/auth/tabs';
import { AccountNotices } from '../../core/errors/account-notices';
import { authRoutes } from './auth.routes';

@Component({ template: '<h1>Elsewhere</h1>' })
class Elsewhere {}

const REFUSED = { status: 401, statusText: 'Unauthorized' };
const PASSWORD = 'correct horse battery';

describe('auth pages', () => {
  const tokens = (restriction?: object) => ({
    accessToken: 'access-token',
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
    refreshTokenExpiresAt: '',
    tokenType: 'Bearer',
    user: { id: 'u-1', username: 'sam' },
    restriction,
  });

  async function open(url: string, signedIn = false) {
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        provideSession(),
        // The real channel would reach test files that run at the same time.
        {
          provide: Tabs,
          useValue: {
            post: () => undefined,
            listen: () => undefined,
            exclusive: (action: () => Promise<void>) => action(),
          },
        },
        provideRouter(
          [
            { path: 'auth', children: authRoutes },
            { path: 'private', canActivate: [signedInOnly], component: Elsewhere },
            { path: '**', component: Elsewhere },
          ],
          withComponentInputBinding(),
        ),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const answer = async (path: string, body: object | null, error?: typeof REFUSED) => {
      const call = await vi.waitFor(() => http.expectOne((request) => request.url === path));
      call.flush(body, error);
      await new Promise((resolve) => setTimeout(resolve));
      await TestBed.inject(ApplicationRef).whenStable();
      return call.request;
    };
    const opening = RouterTestingHarness.create(url);
    await (signedIn
      ? answer('/api/auth/refresh', tokens())
      : answer('/api/auth/refresh', {}, REFUSED));
    const harness = await opening;
    const page = harness.fixture.nativeElement as HTMLElement;
    return {
      page,
      http,
      answer,
      router: TestBed.inject(Router),
      type: (id: string, text: string) => {
        const field = page.querySelector<HTMLInputElement>(`#${id}`)!;
        field.value = text;
        field.dispatchEvent(new Event('input'));
      },
      submit: async () => {
        page.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
        await harness.fixture.whenStable();
      },
      alert: () => page.querySelector('[role=alert]')?.textContent.trim(),
      status: () => page.querySelector('[role=status]')?.textContent.trim(),
    };
  }

  it('asks a guest to sign in, and returns to the page', async () => {
    const { router, type, submit, answer } = await open('/private?tab=2');
    expect(router.url).toBe('/auth/login?returnUrl=%2Fprivate%3Ftab%3D2');

    type('username', ' sam ');
    type('password', PASSWORD);
    await submit();
    const request = await answer('/api/auth/login', tokens());
    expect(request.body).toEqual({
      identifier: 'sam',
      password: PASSWORD,
      refreshTokenDelivery: 'cookie',
    });
    expect(router.url).toBe('/private?tab=2');
  });

  it.each(['//example.com', 'https://example.com/a'])('does not return to %s', async (target) => {
    const { router, type, submit, answer } = await open(
      `/auth/login?returnUrl=${encodeURIComponent(target)}`,
    );
    type('username', 'sam');
    type('password', PASSWORD);
    await submit();
    await answer('/api/auth/login', tokens());
    expect(router.url).toBe('/');
  });

  it('links the terms and the privacy policy at the registration', async () => {
    const { page } = await open('/auth/register');
    expect(page.querySelector('form a[href="/terms"]')?.textContent).toBe('terms of use');
    expect(page.querySelector('form a[href="/privacy"]')?.textContent).toBe('privacy policy');
  });

  it('explains a wrong password', async () => {
    const { type, submit, answer, alert, http } = await open('/auth/login');
    type('username', 'sam');
    type('password', PASSWORD);
    await submit();
    await answer('/api/auth/login', {}, REFUSED);
    expect(alert()).toBe('The username, email address or password is not correct.');
    http.verify();
  });

  it('marks, describes and focuses the first invalid field', async () => {
    const { page, submit, http } = await open('/auth/login');
    document.body.append(page);
    await submit();
    http.expectNone('/api/auth/login');
    const field = page.querySelector<HTMLInputElement>('#username')!;
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toContain('username-error');
    expect(page.querySelector('#username-error')?.textContent).toBe(
      'Enter your username or email address.',
    );
    page.remove();
  });

  it('sends a restricted account to the page about it', async () => {
    const { router, type, submit, answer } = await open('/auth/login?returnUrl=%2Fprivate');
    type('username', 'sam');
    type('password', PASSWORD);
    await submit();
    await answer('/api/auth/login', tokens({ id: 'r-1', type: 'ban' }));
    expect(router.url).toBe('/account/restricted');
    expect(TestBed.inject(AccountNotices).restriction()?.id).toBe('r-1');
  });

  it('sends signed-in users away from the login', async () => {
    const { router } = await open('/auth/login?returnUrl=%2Fprivate', true);
    expect(router.url).toBe('/private');
  });

  it('leaves a private page when the session ends, but not a public one', async () => {
    const { router } = await open('/private', true);
    expect(router.url).toBe('/private');
    TestBed.inject(Session).end();
    await vi.waitFor(() => expect(router.url).toBe('/auth/login?returnUrl=%2Fprivate'));
  });

  it('stays on a public page when the session ends', async () => {
    const { router } = await open('/public', true);
    TestBed.inject(Session).end();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(router.url).toBe('/public');
  });

  it('checks the username, registers, and goes on to the confirmation', async () => {
    const { router, type, submit, answer, status } = await open(
      '/auth/register?returnUrl=%2Fprivate',
    );
    type('username', 'sam');
    const check = await answer('/api/auth/username-available', {
      available: false,
      reason: 'taken',
    });
    expect(check.params.get('username')).toBe('sam');
    expect(status()).toBe('sam is already taken.');

    type('username', 'sam2');
    expect(status()).not.toContain('available');
    await answer('/api/auth/username-available', { available: true });
    expect(status()).toBe('sam2 is available.');

    type('email', 'sam@example.com');
    type('new-password', PASSWORD);
    await submit();
    const request = await answer('/api/auth/register', tokens());
    expect(request.body).toEqual({
      username: 'sam2',
      email: 'sam@example.com',
      password: PASSWORD,
      refreshTokenDelivery: 'cookie',
    });
    expect(router.url).toBe('/account/confirm-email?returnUrl=%2Fprivate');
  });

  it('checks the registration before sending it', async () => {
    const { page, type, submit, http } = await open('/auth/register');
    type('username', 'a b');
    type('email', 'nobody');
    type('new-password', 'short');
    await submit();
    http.expectNone('/api/auth/register');
    expect(page.querySelectorAll('[aria-invalid=true]')).toHaveLength(3);
  });

  it('requests a code for a forgotten password', async () => {
    const { type, submit, answer, status } = await open('/auth/forgot-password');
    type('email', 'sam@example.com');
    await submit();
    await answer('/api/auth/password/forgot', { message: '' });
    expect(status()).toContain('If this address has an account');
  });

  it('sets a new password with the code, which ends the session', async () => {
    const { page, type, submit, answer, alert, status } = await open('/auth/reset-password', true);
    type('code', ' the-code ');
    type('new-password', PASSWORD);
    await submit();
    await answer('/api/auth/password/reset', {}, { status: 400, statusText: 'Bad Request' });
    expect(alert()).toContain('This code is not valid or has expired.');

    await submit();
    const request = await answer('/api/auth/password/reset', null);
    expect(request.body).toEqual({ token: 'the-code', new_password: PASSWORD });
    expect(status()).toContain('Your password is changed.');
    expect(page.querySelector('form')).toBeNull();
    expect(TestBed.inject(Session).user()).toBeNull();
  });

  it.each([
    ['/auth/login', ['username', 'current-password']],
    ['/auth/register', ['username', 'email', 'new-password']],
    ['/auth/reset-password', ['one-time-code', 'new-password']],
  ])('tells password managers what the fields of %s are', async (url, expected) => {
    const { page } = await open(url);
    const fields = [...page.querySelectorAll('input')];
    expect(fields.map((field) => field.autocomplete)).toEqual(expected);
    for (const field of fields) {
      expect(field.name).not.toBe('');
      expect(field.labels).toHaveLength(1);
    }
    expect(page.querySelector('form')?.method).toBe('post');
  });
});
