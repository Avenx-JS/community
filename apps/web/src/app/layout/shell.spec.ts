import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideApi } from '../core/api/provide-api';
import { Account } from '../core/auth/account';
import { Session } from '../core/auth/session';
import { NotificationsService } from '../core/notifications/notifications.service';
import { WebPushService } from '../core/notifications/web-push.service';
import { Shell } from './shell';

@Component({ template: '<h1>First</h1>' })
class First {}

@Component({ template: '<h1>Second</h1><input />' })
class Second {}

@Component({ template: '<p>No heading yet</p>' })
class Third {}

describe('Shell', () => {
  const avatar = signal<{ url: string } | null>(null);
  const moderates = signal(false);
  const isAdmin = signal(false);
  const user = signal<{ id: string; username: string } | null>(null);
  const unreadCount = signal(0);
  const signOut = vi.fn(() => Promise.resolve());
  const releaseBrowser = vi.fn(() => Promise.resolve());

  let page: HTMLElement;

  beforeEach(() => {
    avatar.set(null);
    moderates.set(false);
    isAdmin.set(false);
    user.set(null);
    unreadCount.set(0);
    signOut.mockClear();
    releaseBrowser.mockClear();
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
  });
  afterEach(() => page.remove());

  async function open(url = '/') {
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideRouter([
          { path: '', pathMatch: 'full', component: First },
          { path: 'second', component: Second },
          { path: 'third', component: Third },
        ]),
        { provide: Session, useValue: { user, settled: signal(true), signOut } },
        {
          provide: Account,
          useValue: { moderates, isAdmin, profile: () => ({ avatar: avatar() }) },
        },
        {
          provide: NotificationsService,
          useValue: { unreadCount: unreadCount.asReadonly() },
        },
        { provide: WebPushService, useValue: { releaseBrowser } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    page = fixture.nativeElement as HTMLElement;
    // Only elements in the document can have the focus.
    document.body.append(page);
    const router = TestBed.inject(Router);
    const go = async (to: string) => {
      await router.navigateByUrl(to);
      await fixture.whenStable();
    };
    await go(url);
    return { fixture, go };
  }

  const entries = () => [...page.querySelectorAll('nav a')].map((link) => link.textContent);
  const toggle = () => page.querySelector<HTMLButtonElement>('[aria-controls=menu]')!;

  it('shows moderation and administration only to those who can use them', async () => {
    const { fixture } = await open();
    expect(entries()).toEqual(['Home', 'Communities']);
    user.set({ id: 'u-1', username: 'sam' });
    moderates.set(true);
    await fixture.whenStable();
    expect(entries()).toEqual(['Home', 'Communities', 'Moderation']);
    moderates.set(false);
    isAdmin.set(true);
    await fixture.whenStable();
    expect(entries()).toEqual(['Home', 'Communities', 'Administration']);
  });

  it('shows the notifications link and unread count in the header only when signed in', async () => {
    const { fixture } = await open();
    expect(page.querySelector('.inbox')).toBeNull();
    expect(toggle().getAttribute('aria-label')).toBeNull();

    user.set({ id: 'u-1', username: 'sam' });
    unreadCount.set(1);
    await fixture.whenStable();
    const inbox = page.querySelector<HTMLAnchorElement>('.inbox')!;
    expect(inbox.getAttribute('href')).toBe('/notifications');
    expect(inbox.getAttribute('aria-label')).toBe('Notifications, 1 unread notification');
    expect(inbox.querySelector('.count')?.textContent.trim()).toBe('1');
    expect(toggle().getAttribute('aria-label')).toBe('Menu, 1 unread notification');

    unreadCount.set(120);
    await fixture.whenStable();
    expect(inbox.getAttribute('aria-label')).toBe('Notifications, 120 unread notifications');
    expect(inbox.querySelector('.count')?.textContent.trim()).toBe('99+');
  });

  it('marks the entry of the open page', async () => {
    const { go } = await open();
    const home = page.querySelector('nav a')!;
    expect(home.getAttribute('aria-current')).toBe('page');
    await go('/second');
    expect(home.getAttribute('aria-current')).toBeNull();
  });

  it('loads the avatar through the API, or shows the first letter', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { fixture } = await open();
    expect(page.querySelector('app-avatar')?.textContent.trim()).toBe('S');
    avatar.set({ url: '/media/m-1/file' });
    await fixture.whenStable();
    const image = page.querySelector('app-avatar img')!;
    expect(image.getAttribute('src')).toBe('/api/media/m-1/file');
    image.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(page.querySelector('app-avatar')?.textContent.trim()).toBe('S');
  });

  it('opens the menu, and closes it on Escape and on navigation', async () => {
    const { fixture, go } = await open();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    toggle().click();
    await fixture.whenStable();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');

    const link = page.querySelector<HTMLElement>('nav a')!;
    link.focus();
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle());

    toggle().click();
    await go('/second');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    toggle().click();
    await go('/second');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle());
  });

  it('moves the focus to a new page, but not for a change of the query or at the start', async () => {
    const { go } = await open();
    expect(document.activeElement).toBe(document.body);
    await go('/second');
    expect(document.activeElement?.textContent).toBe('Second');
    const field = page.querySelector('input')!;
    field.focus();
    await go('/second?tab=2');
    expect(document.activeElement).toBe(field);
    await go('/third');
    expect(document.activeElement).toBe(page.querySelector('main'));
  });

  it('skips to the content without leaving the page', async () => {
    await open('/second?tab=2');
    const main = page.querySelector('main')!;
    // jsdom has no layout.
    main.scrollIntoView = vi.fn();
    const link = page.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/second?tab=2#content');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(main);
  });

  it('remembers the chosen theme, and forgets it for the one of the system', async () => {
    await open();
    const select = page.querySelector('select')!;
    expect(select.value).toBe('system');
    const choose = (value: string) => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };
    choose('dark');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
    choose('system');
    expect(document.documentElement.dataset['theme']).toBeUndefined();
    expect(localStorage.getItem('theme')).toBeNull();
  });

  it('starts with the theme that theme.js has applied', async () => {
    document.documentElement.dataset['theme'] = 'dark';
    await open();
    expect(page.querySelector('select')!.value).toBe('dark');
  });

  it('turns off browser notifications before the session ends', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    await open();
    let released!: () => void;
    releaseBrowser.mockReturnValueOnce(new Promise<void>((resolve) => (released = resolve)));

    page.querySelector<HTMLButtonElement>('[aria-label=Account] button')!.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(releaseBrowser).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();

    released();
    await new Promise((resolve) => setTimeout(resolve));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('confirms signing out, and offers to try again when it fails', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { fixture } = await open();
    const button = () => page.querySelector<HTMLButtonElement>('[aria-label=Account] button')!;
    signOut.mockRejectedValueOnce(new Error());
    button().click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(page.querySelector('app-error-state button')?.textContent).toBe('Try again');
    expect(page.querySelector('app-toast-region')?.textContent.trim()).toBe('');

    button().click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(page.querySelector('app-error-state')).toBeNull();
    expect(page.querySelector('app-toast-region [role=status]')?.textContent).toContain(
      'You are signed out.',
    );
  });
});
