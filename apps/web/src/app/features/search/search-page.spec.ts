import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PostResponse } from '../../core/api/generated/models';
import { provideApi } from '../../core/api/provide-api';
import { Session } from '../../core/auth/session';
import { SearchPage } from './search-page';

@Component({ template: '' })
class Elsewhere {}

const samplePost: PostResponse = {
  id: 'p-1',
  title: 'Tomato care',
  content: 'Water deeply',
  type: 'text',
  author_id: 'u-1',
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
  score: 2,
  upvotes: 2,
  downvotes: 0,
  own_vote: null,
  saved: false,
  media: null,
  flair: null,
  nsfw: false,
  spoiler: false,
};

describe('SearchPage', () => {
  const user = signal<{ id: string; username: string } | null>(null);

  beforeEach(() => {
    user.set(null);
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'search', component: SearchPage },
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

  async function open(url: string) {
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
    await settle();
    return { http, page, settle, router: TestBed.inject(Router) };
  }

  it('prompts for a query without calling the API when empty or too short', async () => {
    const { http, page, router } = await open('/search');
    expect(page.textContent).toContain('Enter at least 3 characters to search.');
    http.expectNone((req) => req.url.startsWith('/api/search'));

    await router.navigateByUrl('/search?q=hi');
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    expect(page.textContent).toContain('Enter 3 to 100 characters.');
    http.expectNone((req) => req.url.startsWith('/api/search'));
  });

  it('searches posts with content filters from the URL and caps pagination at 100 pages', async () => {
    const { http, page, settle } = await open(
      '/search?q=tomato&community=gardening&author=kim&from=2026-12-01&to=2026-12-01&sort=new',
    );
    const req = http.expectOne((request) => request.url === '/api/search');
    expect(req.request.params.get('q')).toBe('tomato');
    expect(req.request.params.get('type')).toBe('posts');
    expect(req.request.params.get('sort')).toBe('new');
    expect(req.request.params.get('community')).toBe('gardening');
    expect(req.request.params.get('author')).toBe('kim');
    expect(req.request.params.get('from')).toBe('2026-12-01T00:00:00.000Z');
    expect(req.request.params.get('to')).toBe('2026-12-02T00:00:00.000Z');
    expect(req.request.params.get('page')).toBe('1');
    expect(req.request.params.get('limit')).toBe('20');

    req.flush({
      type: 'posts',
      items: [samplePost],
      page: 1,
      limit: 20,
      total: 5000,
    });
    await settle();

    expect(TestBed.inject(Title).getTitle()).toBe('Search: tomato | Avenx.js Community');
    expect(page.textContent).toContain('5,000 results found');
    expect(page.textContent).toContain('Showing the first 2,000 results.');
    expect(page.textContent).toContain('Tomato care');
    expect(page.textContent).toContain('Page 1 of 100');
  });

  it('renders communities, users, and comments and omits content filters on non-content tabs', async () => {
    const { http, page, settle, router } = await open(
      '/search?q=garden&type=communities&community=ignored',
    );
    const communityReq = http.expectOne((request) => request.url === '/api/search');
    expect(communityReq.request.params.get('type')).toBe('communities');
    expect(communityReq.request.params.has('community')).toBe(false);
    communityReq.flush({
      type: 'communities',
      items: [
        {
          id: 'c-1',
          creator_id: 'u-1',
          name: 'gardening',
          description: 'Grow things',
          created_at: '2026-12-01T10:00:00.000Z',
          visibility: 'restricted',
          nsfw: false,
          allowed_post_types: ['text'],
        },
      ],
      page: 1,
      limit: 20,
      total: 1,
    });
    await settle();
    expect(page.textContent).toContain('gardening');
    expect(page.textContent).toContain('Restricted');
    expect(page.querySelector('a[href="/communities/gardening"]')).not.toBeNull();

    await router.navigateByUrl('/search?q=kim&type=users');
    await settle();
    const userReq = http.expectOne((request) => request.url === '/api/search');
    userReq.flush({
      type: 'users',
      items: [
        {
          username: 'kim',
          display_name: 'Kim Lee',
          bio: 'Hello @sam',
          avatar: null,
          created_at: '2026-12-01T10:00:00.000Z',
        },
      ],
      page: 1,
      limit: 20,
      total: 1,
    });
    await settle();
    expect(page.textContent).toContain('Kim Lee');
    expect(page.querySelector('a[href="/users/kim"]')).not.toBeNull();

    await router.navigateByUrl('/search?q=tomato&type=comments');
    await settle();
    const commentReq = http.expectOne((request) => request.url === '/api/search');
    commentReq.flush({
      type: 'comments',
      items: [
        {
          id: 'cm-1',
          post_id: 'p-1',
          post_title: 'Tomato care',
          community_name: 'gardening',
          content: 'Add compost',
          created_at: '2026-12-02T10:00:00.000Z',
          edited_at: null,
          score: 3,
          upvotes: 3,
          downvotes: 0,
        },
      ],
      page: 1,
      limit: 20,
      total: 1,
    });
    await settle();
    expect(page.textContent).toContain('Add compost');
    expect(page.querySelector('a[href="/posts/p-1#comment-cm-1"]')).not.toBeNull();
  });

  it('shows a specific error when a community filter is not found', async () => {
    const { http, page, settle } = await open('/search?q=tomato&community=unknown');
    http
      .expectOne((request) => request.url === '/api/search')
      .flush({}, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(page.querySelector('[role=alert]')?.textContent).toContain('community was not found');
  });

  it('updates the URL query parameters when submitting the search form', async () => {
    const { http, page, settle, router } = await open('/search');
    const qInput = page.querySelector<HTMLInputElement>('#search-q')!;
    qInput.value = 'spring';
    qInput.dispatchEvent(new Event('input'));
    page.querySelector<HTMLFormElement>('form.search-form')!.dispatchEvent(new Event('submit'));
    await settle();

    expect(router.url).toBe('/search?q=spring');
    http
      .expectOne((request) => request.url === '/api/search')
      .flush({
        type: 'posts',
        items: [],
        page: 1,
        limit: 20,
        total: 0,
      });
    await settle();
    expect(page.textContent).toContain('No results found for “spring”.');
  });
});
