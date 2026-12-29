import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { PostResponse } from '../../core/api/generated/models';
import { provideApi } from '../../core/api/provide-api';
import { Session } from '../../core/auth/session';
import { RulesConsent } from '../../core/rules/rules-consent';
import { Toasts } from '../../core/toasts/toasts';
import { Comments } from './comments';
import { comment, page, post, reply } from './testing';

@Component({ template: '' })
class Elsewhere {}

describe('Comments', () => {
  const user = signal<{ id: string; username: string } | null>(null);

  beforeEach(() => {
    user.set({ id: 'u-1', username: 'sam' });
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: Elsewhere }]),
        {
          provide: Session,
          useValue: { user, settled: signal(true), restored: () => Promise.resolve() },
        },
      ],
    });
  });

  async function open(value: PostResponse = post('p-1')) {
    const fixture: ComponentFixture<Comments> = TestBed.createComponent(Comments);
    fixture.componentRef.setInput('post', value);
    fixture.componentRef.setInput('returnUrl', '/posts/p-1');
    const http = TestBed.inject(HttpTestingController);
    const element = fixture.nativeElement as HTMLElement;
    // Not whenStable: it would wait for the requests that the test answers.
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();
      }
    };
    await settle();
    const button = (label: string) =>
      [...element.querySelectorAll('button')].find(
        (candidate) => candidate.textContent.trim() === label,
      );
    const write = async (text: string, form: HTMLElement = element) => {
      const field = form.querySelector('textarea')!;
      field.value = text;
      field.dispatchEvent(new Event('input'));
      form.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      await settle();
    };
    return {
      fixture,
      http,
      element,
      settle,
      button,
      write,
      text: () => element.textContent.replace(/\s+/g, ' '),
      tree: () => http.expectOne('/api/posts/p-1/comments'),
      contents: () => [...element.querySelectorAll('.content')].map((item) => item.textContent),
    };
  }

  it('shows the thread, with placeholders for removed comments', async () => {
    const { tree, settle, element, text, contents } = await open();
    expect(element.querySelector('[role=status]')?.textContent).toContain('Loading comments');
    tree().flush({
      comments: [
        comment('c-1', {
          replies: [
            {
              id: 'c-2',
              post_id: 'p-1',
              parent_id: 'c-1',
              created_at: '',
              removed: true,
              replies: [comment('c-3', { parent_id: 'c-2', author_username: null })],
            },
          ],
        }),
      ],
    });
    await settle();
    expect(contents()).toEqual(['Text of c-1', 'Text of c-3']);
    expect(text()).toContain('Removed by a moderator.');
    expect(text()).toContain('deleted user');
    // The reply to the placeholder is nested below it.
    expect(element.querySelector('#comment-c-2 + app-comment-list #comment-c-3')).not.toBeNull();
    // Nobody replies to, or votes on, a placeholder.
    expect(element.querySelectorAll('app-vote-buttons')).toHaveLength(2);
  });

  it('loads a large thread a page at a time, with more replies on request', async () => {
    const { tree, http, settle, button, contents } = await open();
    tree().flush({}, { status: 413, statusText: 'Payload Too Large' });
    await settle();
    const top = http.expectOne((request) => request.url === '/api/posts/p-1/comments/top-level');
    expect(top.request.params.toString()).toBe('page=1&limit=50');
    top.flush(page([reply('c-1', { reply_count: 2 })], 51));
    await settle();
    expect(contents()).toEqual(['Text of c-1']);

    button('More replies (2)')!.click();
    await settle();
    const replies = http.expectOne((request) => request.url === '/api/comments/c-1/replies');
    expect(replies.request.params.toString()).toBe('page=1&limit=50');
    replies.flush(page([reply('c-2', { parent_id: 'c-1' }), reply('c-3', { parent_id: 'c-1' })]));
    await settle();
    expect(contents()).toEqual(['Text of c-1', 'Text of c-2', 'Text of c-3']);
    expect(button('More replies (2)')).toBeUndefined();

    button('More comments (1)')!.click();
    await settle();
    const next = http.expectOne((request) => request.url === '/api/posts/p-1/comments/top-level');
    expect(next.request.params.get('page')).toBe('2');
    // The first page again, as a comment came in between: it is not shown twice.
    next.flush(page([reply('c-1'), reply('c-4')], 52, 2));
    await settle();
    expect(contents()).toEqual(['Text of c-1', 'Text of c-2', 'Text of c-3', 'Text of c-4']);
  });

  it('keeps the loaded replies when more cannot be loaded', async () => {
    const { tree, http, settle, button, element } = await open();
    tree().flush({}, { status: 413, statusText: 'Payload Too Large' });
    await settle();
    http
      .expectOne((request) => request.url === '/api/posts/p-1/comments/top-level')
      .flush(page([reply('c-1')], 60));
    await settle();
    button('More comments (10)')!.click();
    await settle();
    http
      .expectOne((request) => request.url === '/api/posts/p-1/comments/top-level')
      .flush({}, { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(element.querySelector('[role=alert]')?.textContent).toContain('Something went wrong');
    expect(element.querySelector('#comment-c-1')).not.toBeNull();
  });

  it('publishes a comment and shows it at once', async () => {
    const { tree, http, settle, write, contents, element } = await open();
    tree().flush({ comments: [comment('c-1')] });
    await settle();
    const show = vi.spyOn(TestBed.inject(Toasts), 'show');

    await write('  Hello there  ');
    const call = http.expectOne('/api/posts/p-1/comments');
    expect(call.request.method).toBe('POST');
    expect(call.request.body).toEqual({ content: 'Hello there' });
    call.flush(comment('c-9', { content: 'Hello there', author_username: 'sam' }));
    await settle();
    expect(contents()).toEqual(['Text of c-1', 'Hello there']);
    expect(show).toHaveBeenCalledWith('Your comment is published.');
    expect(document.activeElement).toBe(element.querySelector('#comment-c-9'));
    expect(element.querySelector('textarea')!.value).toBe('');
  });

  it('keeps the text when publishing fails, and checks it first', async () => {
    const { tree, http, settle, write, text, element } = await open();
    tree().flush({ comments: [] });
    await settle();
    await write('   ');
    expect(text()).toContain('Write something first.');
    http.expectNone((request) => request.method === 'POST');

    await write('Hello');
    http
      .expectOne('/api/posts/p-1/comments')
      .flush(
        { statusCode: 403, reason: 'community_banned' },
        { status: 403, statusText: 'Forbidden' },
      );
    await settle();
    expect(element.querySelector('[role=alert]')).not.toBeNull();
    expect(element.querySelector('textarea')!.value).toBe('Hello');
  });

  it('publishes the comment once the user has accepted the rules', async () => {
    const { tree, http, settle, write, contents } = await open();
    tree().flush({ comments: [] });
    await settle();
    await write('Hello');
    http
      .expectOne('/api/posts/p-1/comments')
      .flush(
        { reason: 'community_rules_not_accepted', community: 'gardening', current_version: 1 },
        { status: 403, statusText: 'Forbidden' },
      );
    await settle();
    TestBed.inject(RulesConsent).request()!.answer(true);
    await settle();
    const call = http.expectOne('/api/posts/p-1/comments');
    expect(call.request.body).toEqual({ content: 'Hello' });
    call.flush(comment('c-9', { content: 'Hello' }));
    await settle();
    expect(contents()).toEqual(['Hello']);
  });

  it('publishes a reply below its comment', async () => {
    const { tree, http, settle, button, write, element } = await open();
    tree().flush({ comments: [comment('c-1')] });
    await settle();
    button('Reply')!.click();
    await settle();
    const form = element.querySelector<HTMLElement>('#comment-c-1 app-comment-form')!;
    expect(document.activeElement).toBe(form.querySelector('textarea'));

    await write('Me too', form);
    const call = http.expectOne('/api/posts/p-1/comments');
    expect(call.request.body).toEqual({ content: 'Me too', parent_id: 'c-1' });
    call.flush(comment('c-2', { parent_id: 'c-1', content: 'Me too' }));
    await settle();
    expect(element.querySelector('#comment-c-1 app-comment-form')).toBeNull();
    expect(element.querySelector('#comment-c-1 + app-comment-list #comment-c-2')).not.toBeNull();
  });

  it('takes no comments on a locked post', async () => {
    const { tree, settle, text, element, button } = await open(
      post('p-1', { locked_at: '2026-12-03T10:00:00.000Z' }),
    );
    tree().flush({ comments: [comment('c-1')] });
    await settle();
    expect(text()).toContain('This post is locked: no new comments.');
    expect(element.querySelector('textarea')).toBeNull();
    expect(button('Reply')).toBeUndefined();
  });

  it('takes no replies below a locked comment', async () => {
    const { tree, settle, text, button } = await open();
    tree().flush({
      comments: [
        comment('c-1', {
          locked_at: '2026-12-03T10:00:00.000Z',
          replies: [comment('c-2', { parent_id: 'c-1' })],
        }),
        comment('c-3'),
      ],
    });
    await settle();
    expect(text()).toContain('Locked: no new replies.');
    // Only c-3 takes replies.
    expect(button('Reply')?.closest('article')?.id).toBe('comment-c-3');
  });

  it('sends guests to sign in, and back here afterwards', async () => {
    user.set(null);
    const { tree, settle, element, button } = await open();
    tree().flush({ comments: [comment('c-1')] });
    await settle();
    expect(element.querySelector('textarea')).toBeNull();
    const link = [...element.querySelectorAll('a')].find(
      (candidate) => candidate.textContent.trim() === 'Sign in to comment',
    )!;
    expect(link.getAttribute('href')).toBe('/auth/login?returnUrl=%2Fposts%2Fp-1');

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/posts/p-1');
    button('Reply')!.click();
    await settle();
    expect(router.url).toBe('/auth/login?returnUrl=%2Fposts%2Fp-1');
  });

  it('says when there are no comments, and when they could not be loaded', async () => {
    const first = await open();
    first.tree().flush({ comments: [] });
    await first.settle();
    expect(first.text()).toContain('No comments yet.');

    TestBed.inject(HttpTestingController).verify();
    const second = await open();
    second.tree().flush({}, { status: 503, statusText: 'Unavailable' });
    await second.settle();
    expect(second.element.querySelector('[role=alert]')?.textContent).toContain(
      'Something went wrong',
    );
    second.element.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    await second.settle();
    second.tree().flush({ comments: [comment('c-1')] });
    await second.settle();
    expect(second.contents()).toEqual(['Text of c-1']);
  });

  it('focuses the linked comment when a comment fragment is present after loading', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/posts/p-1#comment-c-3');
    const { tree, settle, element } = await open();
    document.body.append(element);
    try {
      tree().flush({
        comments: [
          comment('c-1', {
            replies: [comment('c-3', { parent_id: 'c-1' })],
          }),
        ],
      });
      await settle();
      expect(document.activeElement).toBe(element.querySelector('#comment-c-3'));
    } finally {
      element.remove();
    }
  });
});
