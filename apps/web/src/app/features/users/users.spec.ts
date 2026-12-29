import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  PostResponse,
  UserCommentResponse,
  UserProfileResponse,
} from '../../core/api/generated/models';
import { provideApi } from '../../core/api/provide-api';
import { Session } from '../../core/auth/session';
import { UserProfile } from './user-profile';

@Component({ template: '' })
class Elsewhere {}

function profile(changes: Partial<UserProfileResponse> = {}): UserProfileResponse {
  return {
    username: 'alice',
    display_name: 'Alice Vance',
    bio: 'Building with @bob_99',
    avatar: null,
    created_at: '2026-06-01T00:00:00.000Z',
    follower_count: 12,
    following_count: 4,
    ...changes,
  };
}

function post(id: string, changes: Partial<PostResponse> = {}): PostResponse {
  return {
    id,
    title: `Post ${id}`,
    content: 'Check @carol_1',
    type: 'text',
    author_id: 'u-alice',
    author_username: 'alice',
    community_id: 'c-1',
    community_name: 'gardening',
    community_nsfw: false,
    created_at: '2026-12-01T10:00:00.000Z',
    edited_at: null,
    locked_at: null,
    locked_by: null,
    pinned_at: null,
    pinned_by: null,
    score: 2,
    upvotes: 3,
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

function comment(id: string, changes: Partial<UserCommentResponse> = {}): UserCommentResponse {
  return {
    id,
    post_id: 'p-1',
    post_title: 'Thread title',
    community_name: 'gardening',
    content: 'Reply to @dave_2',
    created_at: '2026-12-02T10:00:00.000Z',
    edited_at: null,
    score: 1,
    upvotes: 1,
    downvotes: 0,
    ...changes,
  };
}

describe('UserProfile', () => {
  const user = signal<{ id: string; username: string } | null>(null);

  beforeEach(() => {
    user.set(null);
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'users/:username', component: UserProfile },
            { path: '**', component: Elsewhere },
          ],
          withComponentInputBinding(),
        ),
        {
          provide: Session,
          useValue: { user, settled: signal(true), restored: () => Promise.resolve() },
        },
      ],
    });
  });

  async function open(url = '/users/alice') {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    const http = TestBed.inject(HttpTestingController);
    const page = harness.routeNativeElement!;
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();
      }
    };
    const button = (label: string) =>
      [...page.querySelectorAll('button')].find((el) => el.textContent.trim() === label);
    return {
      http,
      page,
      settle,
      button,
      router: TestBed.inject(Router),
      text: () => page.textContent.replace(/\s+/g, ' '),
    };
  }

  it('shows profile details, linked @mentions, and posts for a guest', async () => {
    const { http, page, settle, text } = await open();
    http.expectOne('/api/users/alice').flush(profile());
    await settle();

    http.expectNone('/api/users/alice/follow-status');
    http.expectNone((req) => req.url.startsWith('/api/users/me/blocked'));
    http
      .expectOne((req) => req.url === '/api/users/alice/posts')
      .flush({ items: [post('p-1')], total: 1, page: 1, limit: 20, sort: 'new' });
    await settle();

    expect(page.querySelector('h1')?.textContent.trim()).toBe('Alice Vance');
    expect(TestBed.inject(Title).getTitle()).toBe('Alice Vance (@alice) | Avenx.js Community');
    expect(text()).toContain('@alice');
    expect(text()).toContain('12');
    expect(text()).toContain('4');
    expect(page.querySelector('.bio a[href="/users/bob_99"]')?.textContent).toBe('@bob_99');
    expect(page.querySelector('a[href="/posts/p-1"]')?.textContent).toBe('Post p-1');
    expect(page.querySelector('a[href="/users/carol_1"]')?.textContent).toBe('@carol_1');
  });

  it('switches to comments tab with sort and page from query params', async () => {
    const { http, page, settle, text } = await open('/users/alice?tab=comments&sort=oldest&page=2');
    http.expectOne('/api/users/alice').flush(profile());
    await settle();

    const call = http.expectOne((req) => req.url === '/api/users/alice/comments');
    expect(call.request.params.toString()).toBe('page=2&limit=20&sort=oldest');
    call.flush({ items: [comment('c-1')], total: 21, page: 2, limit: 20, sort: 'oldest' });
    await settle();

    expect(text()).toContain('Thread title');
    expect(page.querySelector('a[href="/posts/p-1"]')?.textContent).toBe('Thread title');
    expect(page.querySelector('a[href="/users/dave_2"]')?.textContent).toBe('@dave_2');
    expect(text()).toContain('Page 2 of 2');
  });

  it('shows not-found state for unknown usernames', async () => {
    const { http, page, settle, text } = await open('/users/nobody');
    http.expectOne('/api/users/nobody').flush({}, { status: 404, statusText: 'Not Found' });
    await settle();

    expect(page.querySelector('h1')?.textContent.trim()).toBe('User not found');
    expect(TestBed.inject(Title).getTitle()).toBe('User not found | Avenx.js Community');
    expect(text()).toContain('does not exist');
  });

  it('redirects guests to sign in when clicking Follow or Block', async () => {
    const { http, settle, button, router } = await open();
    http.expectOne('/api/users/alice').flush(profile());
    await settle();
    http
      .expectOne((req) => req.url === '/api/users/alice/posts')
      .flush({ items: [], total: 0, page: 1, limit: 20, sort: 'new' });
    await settle();

    button('Follow')!.click();
    await settle();
    expect(router.url).toBe('/auth/login?returnUrl=%2Fusers%2Falice');
  });

  it('hides follow and block controls on the viewer own profile', async () => {
    user.set({ id: 'u-alice', username: 'alice' });
    const { http, settle, button } = await open('/users/Alice');
    http.expectOne('/api/users/Alice').flush(profile());
    await settle();
    http.expectNone('/api/users/alice/follow-status');
    http.expectNone((req) => req.url.startsWith('/api/users/me/blocked'));
    http
      .expectOne((req) => req.url === '/api/users/alice/posts')
      .flush({ items: [], total: 0, page: 1, limit: 20, sort: 'new' });
    await settle();

    expect(button('Follow')).toBeUndefined();
    expect(button('Block')).toBeUndefined();
  });

  it('follows, unfollows, blocks and unblocks another user', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { http, settle, button, text } = await open();
    http.expectOne('/api/users/alice').flush(profile({ follower_count: 10 }));
    await settle();

    http.expectOne('/api/users/alice/follow-status').flush({ following: false, followed_by: true });
    http
      .expectOne((req) => req.url === '/api/users/me/blocked')
      .flush({ items: [], total: 0, page: 1, limit: 100 });
    http
      .expectOne((req) => req.url === '/api/users/alice/posts')
      .flush({ items: [post('p-1')], total: 1, page: 1, limit: 20, sort: 'new' });
    await settle();

    expect(text()).toContain('Follows you');

    button('Follow')!.click();
    await settle();
    const followReq = http.expectOne('/api/users/alice/follow');
    expect(followReq.request.method).toBe('POST');
    followReq.flush(null);
    await settle();
    expect(button('Unfollow')).toBeDefined();
    expect(text()).toContain('11');

    button('Unfollow')!.click();
    await settle();
    const unfollowReq = http.expectOne('/api/users/alice/follow');
    expect(unfollowReq.request.method).toBe('DELETE');
    unfollowReq.flush(null);
    await settle();
    expect(button('Follow')).toBeDefined();
    expect(text()).toContain('10');

    button('Block')!.click();
    await settle();
    const blockReq = http.expectOne('/api/users/me/blocked/alice');
    expect(blockReq.request.method).toBe('POST');
    blockReq.flush(null);
    await settle();
    http.expectOne('/api/users/alice').flush(profile({ follower_count: 10 }));
    http
      .expectOne('/api/users/alice/follow-status')
      .flush({ following: false, followed_by: false });
    http
      .expectOne((req) => req.url === '/api/users/alice/posts')
      .flush({ items: [], total: 0, page: 1, limit: 20, sort: 'new' });
    await settle();
    expect(button('Unblock')).toBeDefined();
    expect(button('Follow')?.disabled).toBe(true);

    button('Unblock')!.click();
    await settle();
    const unblockReq = http.expectOne('/api/users/me/blocked/alice');
    expect(unblockReq.request.method).toBe('DELETE');
    unblockReq.flush(null);
    await settle();
    http.expectOne('/api/users/alice').flush(profile({ follower_count: 10 }));
    http
      .expectOne('/api/users/alice/follow-status')
      .flush({ following: false, followed_by: false });
    http
      .expectOne((req) => req.url === '/api/users/alice/posts')
      .flush({ items: [post('p-1')], total: 1, page: 1, limit: 20, sort: 'new' });
    await settle();
    expect(button('Block')).toBeDefined();
    expect(button('Follow')?.disabled).toBe(false);
  });

  it('shows an alert when follow fails', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { http, page, settle, button } = await open();
    http.expectOne('/api/users/alice').flush(profile());
    await settle();
    http
      .expectOne('/api/users/alice/follow-status')
      .flush({ following: false, followed_by: false });
    http
      .expectOne((req) => req.url === '/api/users/me/blocked')
      .flush({ items: [], total: 0, page: 1, limit: 100 });
    http
      .expectOne((req) => req.url === '/api/users/alice/posts')
      .flush({ items: [], total: 0, page: 1, limit: 20, sort: 'new' });
    await settle();

    button('Follow')!.click();
    await settle();
    http
      .expectOne('/api/users/alice/follow')
      .flush({ statusCode: 403, reason: 'user_blocked' }, { status: 403, statusText: 'Forbidden' });
    await settle();
    expect(page.querySelector('[role=alert]')?.textContent).toContain('blocked');
  });
});
