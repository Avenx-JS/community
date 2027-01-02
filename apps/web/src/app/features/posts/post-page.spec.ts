import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PostResponse } from '../../core/api/generated/models';
import { provideApi } from '../../core/api/provide-api';
import { Session } from '../../core/auth/session';
import { PostPage } from './post-page';
import { post } from './testing';

@Component({ template: '' })
class Elsewhere {}

describe('PostPage', () => {
  const user = signal<{ id: string; username: string } | null>(null);

  beforeEach(() => {
    user.set(null);
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'posts/:id', component: PostPage },
            { path: 'communities/:name', component: Elsewhere },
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

  async function open(id = 'p-1') {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/posts/${id}`);
    const http = TestBed.inject(HttpTestingController);
    const page = harness.routeNativeElement!;
    // Not whenStable: it would wait for the requests that the test answers.
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();
      }
    };
    const answer = async (value: PostResponse) => {
      http.expectOne(`/api/posts/${value.id}`).flush(value);
      await settle();
    };
    return {
      http,
      page,
      settle,
      answer,
      text: () => page.textContent.replace(/\s+/g, ' '),
      heading: () => page.querySelector('h1')?.textContent.trim(),
      comments: () => http.expectOne(`/api/posts/${id}/comments`),
    };
  }

  it('shows the post with its community, author, votes and comments', async () => {
    const { page, answer, text, heading, comments, settle } = await open();
    expect(page.querySelector('[role=status]')?.textContent).toContain('Loading the post');
    await answer(post('p-1', { score: 5, upvotes: 7, downvotes: 2 }));
    expect(heading()).toBe('Title of p-1');
    expect(TestBed.inject(Title).getTitle()).toBe('Title of p-1 | Avenx.js Community');
    expect(text()).toContain('gardening');
    expect(text()).toContain('kim');
    expect(text()).toContain('Text of p-1');
    const counts = page.querySelectorAll('.count .visually-hidden');
    expect([...counts].map((count) => count.textContent.trim())).toEqual([
      '7 upvotes',
      '2 downvotes',
    ]);

    comments().flush({ comments: [] });
    await settle();
    expect(text()).toContain('No comments yet.');
  });

  it('says when the post does not exist', async () => {
    const { http, settle, heading, text } = await open('gone');
    http.expectOne('/api/posts/gone').flush({}, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(heading()).toBe('Post not found');
    expect(TestBed.inject(Title).getTitle()).toBe('Post not found | Avenx.js Community');
    expect(text()).toContain('This post does not exist');
    http.expectNone('/api/posts/gone/comments');
  });

  it('offers to try again when loading failed', async () => {
    const { http, page, settle, answer, heading } = await open();
    http.expectOne('/api/posts/p-1').flush({}, { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(page.querySelector('[role=alert]')?.textContent).toContain('Something went wrong');
    page.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    await settle();
    await answer(post('p-1'));
    expect(heading()).toBe('Title of p-1');
  });

  it('covers a post marked as not safe for work until the reader asks for it', async () => {
    const { page, answer, text, settle } = await open();
    await answer(post('p-1', { nsfw: true, content: 'Hidden text' }));
    expect(text()).toContain('This post is marked as not safe for work.');
    expect(text()).not.toContain('Hidden text');
    const show = [...page.querySelectorAll('button')].find(
      (button) => button.textContent.trim() === 'Show the post',
    )!;
    show.click();
    await settle();
    expect(text()).toContain('Hidden text');
    expect(document.activeElement).toBe(page.querySelector('.body'));
  });

  it('covers spoilers', async () => {
    const { answer, text } = await open();
    await answer(post('p-1', { spoiler: true, content: 'The ending' }));
    expect(text()).toContain('This post contains spoilers.');
    expect(text()).not.toContain('The ending');
  });

  it('shows what users wrote as text', async () => {
    const { page, answer, heading, text } = await open();
    await answer(post('p-1', { title: '<i>title</i>', content: '<img src=x onerror="alert(1)">' }));
    expect(page.querySelector('img, i')).toBeNull();
    expect(heading()).toBe('<i>title</i>');
    expect(text()).toContain('<img src=x onerror="alert(1)">');
  });

  it('links to web addresses, safely', async () => {
    const { page, answer } = await open();
    await answer(post('p-1', { type: 'link', content: 'https://example.com/a' }));
    const link = page.querySelector<HTMLAnchorElement>('article .body a[href]')!;
    expect(link.href).toBe('https://example.com/a');
    expect(link.rel).toBe('nofollow ugc noopener noreferrer');
  });

  it('does not link to other addresses', async () => {
    const { page, answer, text } = await open();
    await answer(post('p-1', { type: 'link', content: 'javascript:alert(1)' }));
    expect(page.querySelector('article .body a[href]')).toBeNull();
    expect(text()).toContain('javascript:alert(1)');
  });

  it('marks a removed post, and takes no votes or comments on it', async () => {
    user.set({ id: 'u-1', username: 'sam' });
    const { page, answer, text } = await open();
    await answer(post('p-1', { removed: true, removal_reason: 'Spam' }));
    expect(text()).toContain('A moderator removed this post. Only moderators see it.');
    expect(text()).toContain('Reason: Spam');
    expect(page.querySelector<HTMLButtonElement>('[aria-label=Upvote]')?.disabled).toBe(true);
    expect(text()).toContain('This post was removed, so it takes no comments.');
    expect(page.querySelector('textarea')).toBeNull();
  });

  it('loads again when someone else signs in', async () => {
    const { http, answer, settle } = await open();
    await answer(post('p-1'));
    user.set({ id: 'u-1', username: 'sam' });
    await settle();
    await answer(post('p-1', { own_vote: 1 }));
    http.match('/api/posts/p-1/comments');
  });

  it('hides edit and delete controls from non-authors and shows delete only for removed author posts', async () => {
    user.set({ id: 'u-other', username: 'alex' });
    const first = await open();
    await first.answer(post('p-1', { author_id: 'u-2' }));
    first.comments().flush({ comments: [] });
    await first.settle();
    expect(first.text()).not.toContain('Edit post');
    expect(first.text()).not.toContain('Delete');

    user.set({ id: 'u-2', username: 'kim' });
    await first.settle();
    await first.answer(post('p-1', { author_id: 'u-2', removed: true }));
    first.http.match('/api/posts/p-1/comments');
    await first.settle();
    expect(first.text()).not.toContain('Edit post');
    expect(first.text()).toContain('Delete');
  });

  it('lets the author edit title and content, and reports moderator label refusals', async () => {
    user.set({ id: 'u-2', username: 'kim' });
    const { http, page, answer, comments, settle } = await open();
    await answer(post('p-1', { author_id: 'u-2', nsfw: true }));
    comments().flush({ comments: [] });
    await settle();

    const clickButton = (label: string) => {
      const btn = [...page.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.includes(label),
      )!;
      btn.click();
    };

    clickButton('Edit post');
    await settle();
    http.expectOne('/api/communities/gardening/flairs?kind=post').flush({ items: [] });
    http
      .expectOne('/api/communities/gardening/moderators?limit=100')
      .flush({ creator: null, items: [], page: 1, limit: 100, total: 0 });
    await settle();

    const titleInput = page.querySelector<HTMLInputElement>('#edit-post-title')!;
    titleInput.value = 'Updated title';
    titleInput.dispatchEvent(new Event('input'));
    const nsfwCheckbox = page.querySelector<HTMLInputElement>('mat-checkbox input')!;
    nsfwCheckbox.click();
    TestBed.tick();

    clickButton('Save changes');
    await settle();

    const patchReq = http.expectOne('/api/posts/p-1');
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ title: 'Updated title' });
    patchReq.flush(
      post('p-1', {
        author_id: 'u-2',
        title: 'Updated title',
        nsfw: true,
        edited_at: '2026-12-03T10:00:00.000Z',
      }),
    );
    await settle();

    const clearNsfw = http.expectOne('/api/posts/p-1/nsfw');
    expect(clearNsfw.request.method).toBe('DELETE');
    clearNsfw.flush({}, { status: 403, statusText: 'Forbidden' });
    await settle();

    expect(page.textContent).toContain(
      'A moderator set this label, so only a moderator can remove it.',
    );

    // Keep NSFW checked and retry save without resending unchanged PATCH.
    nsfwCheckbox.click();
    TestBed.tick();
    clickButton('Save changes');
    await settle();
    http.expectNone('/api/posts/p-1');
  });

  it('deletes the post after confirmation and navigates to its community', async () => {
    user.set({ id: 'u-2', username: 'kim' });
    const { http, page, answer, comments, settle } = await open();
    const router = TestBed.inject(Router);
    await answer(post('p-1', { author_id: 'u-2' }));
    comments().flush({ comments: [] });
    await settle();

    const deleteBtn = [...page.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Delete'),
    )!;
    deleteBtn.click();
    await settle();

    const confirmBtn = [
      ...document.querySelectorAll<HTMLButtonElement>('.cdk-overlay-container button'),
    ].find((b) => b.textContent?.trim() === 'Delete')!;
    confirmBtn.click();
    await settle();

    const deleteReq = http.expectOne('/api/posts/p-1');
    expect(deleteReq.request.method).toBe('DELETE');
    deleteReq.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(router.url).toBe('/communities/gardening');
  });

  it('loads paginated revision history and notes when older edits are missing', async () => {
    const { http, page, answer, comments, settle } = await open();
    await answer(post('p-1', { edited_at: '2026-12-03T10:00:00.000Z' }));
    comments().flush({ comments: [] });
    await settle();

    const historyBtn = [...page.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Revision history'),
    )!;
    historyBtn.click();
    await settle();

    const revReq = http.expectOne('/api/posts/p-1/revisions?page=1&limit=10');
    revReq.flush({
      current: {
        title: 'Current title',
        content: 'Current text',
        version_at: '2026-12-03T10:00:00.000Z',
        edited: true,
      },
      items: [
        {
          title: 'Old title',
          content: 'Old text',
          version_at: '2026-12-01T10:00:00.000Z',
          replaced_at: '2026-12-03T10:00:00.000Z',
        },
      ],
      page: 1,
      limit: 10,
      total: 12,
      complete: false,
    });
    await settle();

    const overlayText = document.querySelector('.cdk-overlay-container')?.textContent ?? '';
    expect(overlayText).toContain('Earlier edits made before revision history');
    expect(overlayText).toContain('Current title');
    expect(overlayText).toContain('Old title');

    const nextBtn = [
      ...document.querySelectorAll<HTMLButtonElement>('.cdk-overlay-container button'),
    ].find((b) => b.textContent?.trim() === 'Next')!;
    nextBtn.click();
    await settle();
    http.expectOne('/api/posts/p-1/revisions?page=2&limit=10').flush({
      current: {
        title: 'Current title',
        content: 'Current text',
        version_at: '2026-12-03T10:00:00.000Z',
        edited: true,
      },
      items: [],
      page: 2,
      limit: 10,
      total: 12,
      complete: false,
    });
    await settle();
    expect(document.querySelector('.cdk-overlay-container')?.textContent).toContain('Page 2 of 2');
  });
});
