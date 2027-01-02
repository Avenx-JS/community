import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CommunityDetailResponse, MediaResponse } from '../../core/api/generated/models';
import { provideApi } from '../../core/api/provide-api';
import { Session } from '../../core/auth/session';
import { RulesConsent } from '../../core/rules/rules-consent';
import { CreatePost } from './create-post';
import { post } from './testing';

@Component({ template: '<h1>Post destination</h1>' })
class PostDest {}

function community(changes: Partial<CommunityDetailResponse> = {}): CommunityDetailResponse {
  return {
    id: 'c-1',
    creator_id: 'u-9',
    name: 'gardening',
    description: 'Plants',
    created_at: '2026-12-01T10:00:00.000Z',
    visibility: 'public',
    nsfw: false,
    allowed_post_types: ['text', 'link', 'media'],
    icon: null,
    banner: null,
    ...changes,
  };
}

const uploadedImage: MediaResponse = {
  id: 'm-1',
  kind: 'image',
  mime_type: 'image/png',
  size_bytes: 2048,
  width: 800,
  height: 600,
  url: '/media/m-1/file',
  created_at: '2026-12-10T10:00:00.000Z',
};

describe('CreatePost', () => {
  const user = signal<{ id: string; username: string } | null>({ id: 'u-1', username: 'sam' });
  const run = vi.fn(<T>(action: () => Promise<T>) => action());

  beforeEach(() => {
    user.set({ id: 'u-1', username: 'sam' });
    run.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'create-post', component: CreatePost },
            { path: 'posts/:id', component: PostDest },
            { path: '**', component: PostDest },
          ],
          withComponentInputBinding(),
        ),
        {
          provide: Session,
          useValue: { user, settled: signal(true), restored: () => Promise.resolve() },
        },
        { provide: RulesConsent, useValue: { run } },
      ],
    });
  });

  async function settle() {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    }
  }

  async function open(
    url = '/create-post?community=gardening',
    detail: CommunityDetailResponse = community(),
    flairs = [
      { id: 'f-1', text: 'Question', background_color: null, kind: 'post', mod_only: false },
      { id: 'f-2', text: 'Mod only', background_color: null, kind: 'post', mod_only: true },
    ],
    moderators: {
      creator: { username: string; role: string } | null;
      items: { username: string; role: string }[];
    } = {
      creator: { username: 'founder', role: 'creator' },
      items: [],
    },
    subscribed = true,
  ) {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    const http = TestBed.inject(HttpTestingController);
    const page = harness.routeNativeElement!;
    await settle();

    http
      .match('/api/subscriptions?limit=100')
      .forEach((req) => req.flush({ items: [], page: 1, limit: 100, total: 0 }));
    http
      .match('/api/communities?sort=name&limit=100')
      .forEach((req) => req.flush({ items: [detail], page: 1, limit: 100, total: 1 }));
    http.match(`/api/communities/${detail.name}`).forEach((req) => req.flush(detail));
    await settle();

    http
      .match(`/api/communities/${detail.name}/flairs?kind=post`)
      .forEach((req) => req.flush({ items: flairs }));
    http
      .match(`/api/communities/${detail.name}/moderators?limit=100`)
      .forEach((req) =>
        req.flush({ ...moderators, page: 1, limit: 100, total: moderators.items.length }),
      );
    http
      .match(`/api/communities/${detail.name}/subscription`)
      .forEach((req) => req.flush({ subscribed }));
    await settle();

    const setField = (selector: string, value: string) => {
      const element = page.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
      element.value = value;
      element.dispatchEvent(new Event('input'));
      TestBed.tick();
    };
    const clickButton = (label: string) => {
      const button = [...page.querySelectorAll<HTMLButtonElement>('button')].find(
        (candidate) => candidate.textContent?.trim() === label,
      )!;
      button.click();
    };

    return { http, page, setField, clickButton, router: TestBed.inject(Router) };
  }

  it('publishes a text post wrapped in RulesConsent and navigates to the post', async () => {
    const { http, page, setField, clickButton, router } = await open();
    setField('#post-title', 'Spring seeds');
    setField('#post-content', 'Planting tomatoes this week.');
    clickButton('Publish post');
    await settle();

    expect(run).toHaveBeenCalledTimes(1);
    const req = http.expectOne('/api/posts');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      community_id: 'c-1',
      type: 'text',
      title: 'Spring seeds',
      content: 'Planting tomatoes this week.',
    });
    req.flush(post('p-9', { title: 'Spring seeds' }));
    await settle();

    expect(router.url).toBe('/posts/p-9');
    expect(page.textContent).toBeDefined();
  });

  it('switches automatically to an allowed post type and blocks restricted non-members notice', async () => {
    const { page } = await open(
      '/create-post?community=links-only',
      community({
        name: 'links-only',
        visibility: 'restricted',
        allowed_post_types: ['link'],
      }),
      [],
      { creator: { username: 'founder', role: 'creator' }, items: [] },
      false,
    );

    expect(page.textContent).toContain('Allowed post types: Link.');
    expect(page.textContent).toContain('Only members can post in links-only.');
    expect(page.querySelector('#post-content')?.tagName).toBe('INPUT');
  });

  it('shows a safe preview of text and link posts without interpreting HTML', async () => {
    const { page, setField, clickButton } = await open();
    setField('#post-title', '<b>Bold?</b>');
    setField('#post-content', '<script>alert(1)</script>');
    clickButton('Preview');
    await settle();

    const preview = page.querySelector('[aria-label="Post preview"]')!;
    expect(preview.querySelector('b, script')).toBeNull();
    expect(preview.textContent).toContain('<b>Bold?</b>');
    expect(preview.textContent).toContain('<script>alert(1)</script>');
  });

  it('updates link href, flair, NSFW, and spoiler when editing between two previews', async () => {
    const { page, setField, clickButton } = await open();
    clickButton('Link');
    await settle();
    setField('#post-title', 'First title');
    setField('#post-content', 'https://example.com/first');
    clickButton('Preview');
    await settle();

    let preview = page.querySelector('[aria-label="Post preview"]')!;
    expect(preview.querySelector<HTMLAnchorElement>('a[rel~="noopener"]')?.href).toBe(
      'https://example.com/first',
    );
    expect(preview.textContent).not.toContain('NSFW');
    expect(preview.textContent).not.toContain('Spoiler');
    expect(preview.textContent).not.toContain('Question');

    clickButton('Back to editor');
    await settle();
    setField('#post-content', 'https://example.com/second');
    const checkboxes = [...page.querySelectorAll<HTMLInputElement>('mat-checkbox input')];
    checkboxes[0].click();
    checkboxes[1].click();
    page.querySelector<HTMLElement>('mat-select[aria-label="Post flair"]')!.click();
    await settle();
    const questionOption = [
      ...document.querySelectorAll<HTMLElement>('.cdk-overlay-container mat-option'),
    ].find((option) => option.textContent?.trim() === 'Question')!;
    questionOption.click();
    await settle();

    clickButton('Preview');
    await settle();

    preview = page.querySelector('[aria-label="Post preview"]')!;
    expect(preview.querySelector<HTMLAnchorElement>('a[rel~="noopener"]')?.href).toBe(
      'https://example.com/second',
    );
    expect(preview.textContent).toContain('https://example.com/second');
    expect(preview.textContent).toContain('NSFW');
    expect(preview.textContent).toContain('Spoiler');
    expect(preview.textContent).toContain('Question');
  });

  it('uploads, removes, and attaches media when creating a media post', async () => {
    const { http, page, setField, clickButton, router } = await open();
    clickButton('Media');
    await settle();

    const fileInput = page.querySelector<HTMLInputElement>('#post-media')!;
    const badFile = new File(['x'], 'notes.pdf', { type: 'application/pdf' });
    Object.defineProperty(fileInput, 'files', { value: [badFile], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('Choose a JPEG, PNG, GIF, WebP');

    const goodFile = new File(['img'], 'photo.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [goodFile], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await settle();
    const uploadReq = http.expectOne('/api/media');
    expect(uploadReq.request.method).toBe('POST');
    uploadReq.flush(uploadedImage);
    await settle();
    expect(page.querySelector('img.media-preview')?.getAttribute('src')).toBe(
      '/api/media/m-1/file',
    );

    const replaceFile = new File(['img2'], 'photo2.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [replaceFile], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await settle();
    http.expectOne('/api/media').flush({ ...uploadedImage, id: 'm-2', url: '/media/m-2/file' });
    await settle();
    const deleteReq = http.expectOne('/api/media/m-1');
    expect(deleteReq.request.method).toBe('DELETE');
    deleteReq.flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    setField('#post-title', 'My garden');
    setField('#post-content', 'Morning sun');
    clickButton('Publish post');
    await settle();

    const createReq = http.expectOne('/api/posts');
    expect(createReq.request.body).toEqual({
      community_id: 'c-1',
      type: 'media',
      title: 'My garden',
      content: 'Morning sun',
      media_id: 'm-2',
    });
    createReq.flush(post('p-10', { type: 'media', media: { ...uploadedImage, id: 'm-2' } }));
    await settle();
    expect(router.url).toBe('/posts/p-10');
  });

  it('maps API validation errors to the right fields', async () => {
    const { http, page, setField, clickButton } = await open();
    setField('#post-title', 'Valid');
    setField('#post-content', 'Valid text');
    clickButton('Publish post');
    await settle();

    http.expectOne('/api/posts').flush(
      {
        message: ['title must be shorter than or equal to 300 characters'],
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();
    expect(page.textContent).toContain('Title must be 1 to 300 characters');
  });

  it('retries only failed label calls after post creation succeeds', async () => {
    const { http, page, setField, clickButton, router } = await open();
    setField('#post-title', 'Marked post');
    setField('#post-content', 'Sensitive text');

    const checkboxes = [...page.querySelectorAll<HTMLInputElement>('mat-checkbox input')];
    checkboxes[0].click();
    TestBed.tick();

    clickButton('Publish post');
    await settle();

    http.expectOne('/api/posts').flush(post('p-12', { title: 'Marked post' }));
    await settle();

    const nsfwReq = http.expectOne('/api/posts/p-12/nsfw');
    expect(nsfwReq.request.method).toBe('PUT');
    nsfwReq.flush({}, { status: 503, statusText: 'Unavailable' });
    await settle();

    expect(page.textContent).toContain('Your post has been published, but some labels or flair');
    expect(page.textContent).toContain('NSFW mark:');

    clickButton('Retry missing labels');
    await settle();
    http.expectNone('/api/posts');
    const retryReq = http.expectOne('/api/posts/p-12/nsfw');
    retryReq.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(router.url).toBe('/posts/p-12');
  });
});
