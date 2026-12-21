import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PostResponse } from '../../core/api/generated/models';
import { provideApi } from '../../core/api/provide-api';
import { Session, SESSION_REQUEST } from '../../core/auth/session';
import { Home } from './home';

@Component({ template: '' })
class Elsewhere {}

function post(id: string, changes: Partial<PostResponse> = {}): PostResponse {
  return {
    id,
    title: `Title of ${id}`,
    content: `Text of ${id}`,
    type: 'text',
    author_id: 'u-2',
    author_username: 'kim',
    community_id: 'c-1',
    community_name: 'gardening',
    community_nsfw: false,
    created_at: '2026-12-01T10:00:00.000Z',
    edited_at: null,
    locked_at: null,
    locked_by: null,
    pinned_at: null,
    pinned_by: null,
    score: 3,
    upvotes: 4,
    downvotes: 1,
    own_vote: null,
    saved: false,
    media: null,
    flair: null,
    nsfw: false,
    spoiler: false,
    ...changes,
  };
}

const list = (items: PostResponse[], total = items.length) => ({
  items,
  total,
  page: 1,
  limit: 20,
  sort: 'new',
});

describe('Home', () => {
  const user = signal<{ id: string; username: string } | null>(null);
  const settled = signal(true);
  const presumedGuest = signal(false);

  beforeEach(() => {
    user.set(null);
    settled.set(true);
    presumedGuest.set(false);
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: '', component: Home },
            { path: '**', component: Elsewhere },
          ],
          withComponentInputBinding(),
        ),
        {
          provide: Session,
          useValue: { user, settled, presumedGuest, restored: () => Promise.resolve() },
        },
      ],
    });
  });

  async function open(url = '/') {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    const http = TestBed.inject(HttpTestingController);
    const page = harness.routeNativeElement!;
    // Not whenStable: it would wait for the request that the test answers.
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();
      }
    };
    return {
      harness,
      http,
      page,
      settle,
      text: () => page.textContent.replace(/\s+/g, ' '),
      request: () => http.expectOne((request) => request.url.startsWith('/api/')),
      titles: () => [...page.querySelectorAll('h2')].map((heading) => heading.textContent.trim()),
    };
  }

  it('shows guests the public posts', async () => {
    const { request, settle, titles, page } = await open();
    expect(page.querySelector('[role=status]')?.textContent).toContain('Loading posts');
    const call = request();
    expect(call.request.url).toBe('/api/posts');
    expect(call.request.params.toString()).toBe('page=1&limit=20&sort=new');
    call.flush(list([post('p-1'), post('p-2')]));
    await settle();
    expect(titles()).toEqual(['Title of p-1', 'Title of p-2']);
    expect(page.querySelector('h1')?.textContent).toBe('Posts');
    // A guest has no feed to choose from.
    expect(page.querySelector('nav[aria-label=Show]')).toBeNull();
    expect(page.querySelector('a[href="/posts/p-1"]')).not.toBeNull();
  });

  it('shows signed-in users their feed, as the address says', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { request, settle, page } = await open('/?source=following&sort=top&time=week&page=2');
    const call = request();
    expect(call.request.url).toBe('/api/feed');
    expect(call.request.params.toString()).toBe(
      'page=2&limit=20&sort=top&time=week&source=following',
    );
    call.flush(list([post('p-1')], 21));
    await settle();
    expect(page.querySelector('h1')?.textContent).toBe('Your feed');
    const current = [...page.querySelectorAll('[aria-current]')].map((link) => link.textContent);
    expect(current).toEqual(['Following', 'Top', 'Week']);
    expect(page.querySelector('nav[aria-label=Pages]')?.textContent).toContain('Page 2 of 2');
  });

  it('takes anything unknown in the address for the default', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { request } = await open('/?source=evil&sort=up&time=week&page=-3');
    expect(request().request.params.toString()).toBe(
      'page=1&limit=20&sort=new&source=subscriptions',
    );
  });

  it('keeps the other choices when one changes, and starts at the first page', async () => {
    const { request, settle, page, harness } = await open('/?sort=top&time=week&page=3');
    request().flush(list([]));
    await settle();
    const hot = [...page.querySelectorAll('a')].find((link) => link.textContent === 'Hot')!;
    expect(hot.getAttribute('href')).toBe('/?sort=hot');
    hot.click();
    await settle();
    expect(harness.routeNativeElement).toBeTruthy();
    expect(request().request.params.toString()).toBe('page=1&limit=20&sort=hot');
  });

  it('waits for the session, and loads again for another user', async () => {
    settled.set(false);
    const { http, settle, request } = await open();
    http.expectNone(() => true);
    user.set({ id: 'u-1', username: 'sam' });
    settled.set(true);
    await settle();
    request().flush(list([post('p-1', { own_vote: 1 })]));
    await settle();
    user.set(null);
    await settle();
    expect(request().request.url).toBe('/api/posts');
  });

  describe('on a page from the server', () => {
    beforeEach(() => {
      settled.set(false);
      presumedGuest.set(true);
    });

    it('shows the public posts at once, and keeps them for a guest', async () => {
      const { http, settle, request, titles, page } = await open();
      // Anything but the posts would discard the HTML of the server.
      expect(page.querySelector('app-loading-state')).toBeNull();
      const call = request();
      expect(call.request.url).toBe('/api/posts');
      expect(call.request.context.get(SESSION_REQUEST)).toBeNull();
      call.flush(list([post('p-1')]));
      await settle();

      settled.set(true);
      presumedGuest.set(false);
      await settle();
      http.expectNone(() => true);
      expect(titles()).toEqual(['Title of p-1']);
    });

    it('keeps the public posts until the feed of a signed-in user is there', async () => {
      const { settle, request, titles, page } = await open();
      request().flush(list([post('p-1')]));
      await settle();

      user.set({ id: 'u-1', username: 'sam' });
      settled.set(true);
      presumedGuest.set(false);
      await settle();
      const call = request();
      expect(call.request.url).toBe('/api/feed');
      expect(titles()).toEqual(['Title of p-1']);
      expect(page.querySelector('app-loading-state')).toBeNull();
      call.flush(list([post('p-2')]));
      await settle();
      expect(titles()).toEqual(['Title of p-2']);
    });
  });

  describe('without a choice in the address', () => {
    const noFeed = async (subscriptions: number, url = '/') => {
      user.set({ id: 'u-1', username: 'sam' });
      const opened = await open(url);
      const feed = opened.request();
      expect(feed.request.url).toBe('/api/feed');
      feed.flush(list([]));
      await opened.settle();
      const check = opened.request();
      expect(check.request.urlWithParams).toBe('/api/subscriptions?limit=1');
      check.flush({ items: [], total: subscriptions, page: 1, limit: 1 });
      await opened.settle();
      return opened;
    };

    it('starts users without subscriptions on the public posts', async () => {
      const { request, settle, titles, page } = await noFeed(0, '/?sort=hot');
      expect(TestBed.inject(Router).url).toBe('/?sort=hot&source=public');
      const call = request();
      expect(call.request.url).toBe('/api/posts');
      expect(page.querySelector('app-empty-state')).toBeNull();
      call.flush(list([post('p-1')]));
      await settle();
      expect(titles()).toEqual(['Title of p-1']);
      // Their feed stays within reach, which takes a choice in the address.
      const own = page.querySelector('nav[aria-label=Show] a')!;
      expect(own.textContent).toBe('Subscriptions');
      expect(own.getAttribute('href')).toContain('source=subscriptions');
    });

    it('keeps the empty feed of a user with subscriptions', async () => {
      const { http, page } = await noFeed(2);
      http.expectNone(() => true);
      expect(TestBed.inject(Router).url).toBe('/');
      expect(page.querySelector('app-empty-state a')).not.toBeNull();
    });

    it('keeps the posts of a page from the server on the way', async () => {
      settled.set(false);
      presumedGuest.set(true);
      const { request, settle, titles, page } = await open();
      request().flush(list([post('p-1')]));
      await settle();
      user.set({ id: 'u-1', username: 'sam' });
      settled.set(true);
      presumedGuest.set(false);
      await settle();
      request().flush(list([]));
      await settle();
      request().flush({ items: [], total: 0, page: 1, limit: 1 });
      await settle();
      const call = request();
      expect(call.request.url).toBe('/api/posts');
      expect(titles()).toEqual(['Title of p-1']);
      expect(page.querySelector('app-loading-state')).toBeNull();
      call.flush(list([post('p-1', { own_vote: 1 })]));
      await settle();
      expect(titles()).toEqual(['Title of p-1']);
    });

    it('does not call a user back who has left meanwhile', async () => {
      user.set({ id: 'u-1', username: 'sam' });
      const { harness, request, settle } = await open();
      request().flush(list([]));
      await settle();
      const check = request();
      await harness.navigateByUrl('/elsewhere');
      check.flush({ items: [], total: 0, page: 1, limit: 1 });
      await settle();
      expect(TestBed.inject(Router).url).toBe('/elsewhere');
    });
  });

  it.each([
    ['subscriptions', 'the communities you subscribe to'],
    ['following', 'the people you follow'],
    ['all', 'your communities and the people you follow'],
  ])('leads from an empty feed (source=%s) to the public posts', async (source, reason) => {
    user.set({ id: 'u-1', username: 'sam' });
    const { harness, request, settle, text, titles, page } = await open(
      `/?sort=hot&source=${source}`,
    );
    document.body.append(harness.fixture.nativeElement as HTMLElement);
    request().flush(list([]));
    await settle();
    expect(text()).toContain(reason);

    const link = page.querySelector<HTMLAnchorElement>('app-empty-state a')!;
    expect(link.textContent.trim()).toBe('Show all public posts');
    expect(link.getAttribute('href')).toContain('source=public');
    link.focus();
    link.click();
    await settle();
    // The choice is in the address, next to the order.
    expect(TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams).toEqual({
      sort: 'hot',
      source: 'public',
    });
    const call = request();
    expect(call.request.url).toBe('/api/posts');
    expect(call.request.params.toString()).toBe('page=1&limit=20&sort=hot');
    call.flush(list([post('p-1')]));
    await settle();
    expect(titles()).toEqual(['Title of p-1']);
    expect(page.querySelector('nav[aria-label=Show] [aria-current]')?.textContent).toBe('Public');
    const heading = page.querySelector('h1')!;
    expect(heading.textContent).toBe('Posts');
    // The link is gone, and must not take the focus with it.
    expect(document.activeElement).toBe(heading);
  });

  it('offers no way out where there is none', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { request, settle, text, page } = await open('/?source=public');
    request().flush(list([]));
    await settle();
    expect(text()).toContain('No posts yet.');
    expect(page.querySelector('app-empty-state a')).toBeNull();
  });

  it('says when there is nothing, and when loading failed', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { request, settle, text, page } = await open('/?source=following');
    request().flush(list([]));
    await settle();
    expect(text()).toContain('posts from the people you follow, and there are none');

    page.querySelector<HTMLAnchorElement>('nav[aria-label=Show] a')!.click();
    await settle();
    request().flush({}, { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(page.querySelector('[role=alert]')?.textContent).toContain('Something went wrong');
    page.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    await settle();
    request().flush(list([post('p-1')]));
    await settle();
    expect(page.querySelector('[role=alert]')).toBeNull();
  });

  it('shows what users wrote as text, and hides labelled content', async () => {
    const { request, settle, page, text } = await open();
    request().flush(
      list([
        post('p-1', { title: '<img src=x onerror="alert(1)">', content: '<b>bold</b>' }),
        post('p-2', { nsfw: true, content: 'Hidden text' }),
        post('p-3', { spoiler: true, content: 'The ending' }),
        post('p-4', { type: 'link', content: 'https://example.com/a/b' }),
        post('p-5', { author_username: null, community_nsfw: true }),
      ]),
    );
    await settle();
    expect(page.querySelector('img, b')).toBeNull();
    expect(text()).toContain('<img src=x onerror="alert(1)">');
    expect(text()).toContain('<b>bold</b>');
    expect(text()).not.toContain('Hidden text');
    expect(text()).not.toContain('The ending');
    expect(text()).toContain('Link to example.com');
    expect(text()).toContain('deleted user');
    expect(page.querySelectorAll('app-badge')).toHaveLength(3);
  });
});
