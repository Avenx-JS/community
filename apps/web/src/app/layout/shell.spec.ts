import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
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
      // Compiled first, because of the dialog in its @defer block.
      imports: [Shell],
      providers: [
        provideApi(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter([
          { path: '', pathMatch: 'full', component: First },
          { path: 'second', component: Second },
          { path: 'third', component: Third },
          { path: 'search', component: First },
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
    await TestBed.compileComponents();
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

  const entries = () =>
    [...page.querySelectorAll('nav a:not(.inbox) .label')].map((label) => label.textContent);
  const settle = async (fixture: { whenStable(): Promise<unknown> }) => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  // The menus open in an overlay, outside of the page.
  const menuItems = () => [
    ...document.querySelectorAll<HTMLElement>('.cdk-overlay-container [mat-menu-item]'),
  ];
  const openMenu = async (
    fixture: { whenStable(): Promise<unknown> },
    trigger: string,
  ): Promise<HTMLElement[]> => {
    page.querySelector<HTMLElement>(trigger)!.click();
    await settle(fixture);
    return menuItems();
  };
  const clickSignOut = async (fixture: { whenStable(): Promise<unknown> }) => {
    const items = await openMenu(fixture, '[aria-label=Account] button');
    items.find((item) => item.textContent.includes('Sign out'))!.click();
    await settle(fixture);
  };

  it('shows moderation and administration only to those who can use them', async () => {
    const { fixture } = await open();
    expect(entries()).toEqual(['Home', 'Communities']);
    user.set({ id: 'u-1', username: 'sam' });
    moderates.set(true);
    await fixture.whenStable();
    expect(entries()).toEqual(['Home', 'Communities', 'Create post', 'Moderation']);
    moderates.set(false);
    isAdmin.set(true);
    await fixture.whenStable();
    expect(entries()).toEqual(['Home', 'Communities', 'Create post', 'Admin']);
  });

  it('shows the notifications link and unread count only when signed in', async () => {
    const { fixture } = await open();
    expect(page.querySelector('.inbox')).toBeNull();

    user.set({ id: 'u-1', username: 'sam' });
    unreadCount.set(1);
    await fixture.whenStable();
    const inbox = page.querySelector<HTMLAnchorElement>('.inbox')!;
    expect(inbox.getAttribute('href')).toBe('/notifications');
    expect(inbox.getAttribute('aria-label')).toBe('Notifications, 1 unread notification');
    expect(inbox.querySelector('.mat-badge-content')?.textContent.trim()).toBe('1');

    unreadCount.set(120);
    await fixture.whenStable();
    expect(inbox.getAttribute('aria-label')).toBe('Notifications, 120 unread notifications');
    expect(inbox.querySelector('.mat-badge-content')?.textContent.trim()).toBe('99+');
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

  it('leads to the profile from the menu of the account', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { fixture } = await open();
    const [profile, signOutItem] = await openMenu(fixture, '[aria-label=Account] button');
    expect(profile.textContent).toContain('sam');
    expect(profile.getAttribute('href')).toBe('/users/sam');
    expect(signOutItem.textContent).toContain('Sign out');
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
    const { fixture } = await open();
    const checked = (items: HTMLElement[]) =>
      items
        .filter((item) => item.getAttribute('aria-checked') === 'true')
        .map((item) => item.textContent.trim());
    let items = await openMenu(fixture, '[aria-label=Theme]');
    expect(items.map((item) => item.textContent.trim())).toEqual(['System', 'Light', 'Dark']);
    expect(checked(items)).toEqual(['System']);
    items[2].click();
    await settle(fixture);
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');

    items = await openMenu(fixture, '[aria-label=Theme]');
    expect(checked(items)).toEqual(['Dark']);
    items[0].click();
    await settle(fixture);
    expect(document.documentElement.dataset['theme']).toBeUndefined();
    expect(localStorage.getItem('theme')).toBeNull();
  });

  it('starts with the theme that theme.js has applied', async () => {
    document.documentElement.dataset['theme'] = 'dark';
    await open();
    expect(page.querySelector('[aria-label=Theme] app-icon')?.getAttribute('data-icon')).toBe(
      'dark_mode',
    );
  });

  it('turns off browser notifications before the session ends', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { fixture } = await open();
    let released!: () => void;
    releaseBrowser.mockReturnValueOnce(new Promise<void>((resolve) => (released = resolve)));

    await clickSignOut(fixture);
    expect(releaseBrowser).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();

    released();
    await new Promise((resolve) => setTimeout(resolve));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('confirms signing out, and offers to try again when it fails', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { fixture } = await open();
    signOut.mockRejectedValueOnce(new Error());
    await clickSignOut(fixture);
    expect(page.querySelector('app-error-state button')?.textContent).toBe('Try again');
    expect(document.querySelector('app-toast')).toBeNull();

    await clickSignOut(fixture);
    expect(page.querySelector('app-error-state')).toBeNull();
    expect(document.querySelector('app-toast')?.textContent).toContain('You are signed out.');
  });

  it('submits the header search form to /search with the trimmed query', async () => {
    const { fixture } = await open();
    const router = TestBed.inject(Router);
    expect(page.querySelector('a.search-link')?.getAttribute('href')).toBe('/search');

    const input = page.querySelector<HTMLInputElement>('form.header-search input')!;
    input.value = '  gardening  ';
    input.dispatchEvent(new Event('input'));
    page.querySelector<HTMLFormElement>('form.header-search')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(router.url).toBe('/search?q=gardening');
  });
});
