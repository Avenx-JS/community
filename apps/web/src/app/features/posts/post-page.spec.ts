import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding } from '@angular/router';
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
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'posts/:id', component: PostPage },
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
});
