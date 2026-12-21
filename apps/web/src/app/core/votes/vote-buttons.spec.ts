import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideApi } from '../api/provide-api';
import { Session } from '../auth/session';
import { Votable, VoteButtons } from './vote-buttons';

@Component({
  imports: [VoteButtons],
  template: `<app-vote-buttons [target]="target()" label="Vote on the post" [item]="item()" />`,
})
class Host {
  readonly target = signal<'post' | 'comment'>('post');
  readonly item = signal<Votable>({ id: 'p-1', upvotes: 7, downvotes: 2, own_vote: null });
}

@Component({ template: '' })
class Empty {}

describe('VoteButtons', () => {
  const user = signal<{ id: string; username: string } | null>({ id: 'u-1', username: 'sam' });

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: Empty }]),
        {
          provide: Session,
          useValue: { user, settled: signal(true), restored: () => Promise.resolve() },
        },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const settle = async () => {
      // Through the session check and the HTTP client.
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve));
      }
      await fixture.whenStable();
    };
    const shown = (kind: 'up' | 'down') =>
      page.querySelector(`.count[data-kind=${kind}] [aria-hidden=true]`)!.textContent.trim();
    const heard = (kind: 'up' | 'down') =>
      page.querySelector(`.count[data-kind=${kind}] .visually-hidden`)!.textContent.trim();
    return {
      fixture,
      http,
      settle,
      up: () => page.querySelector<HTMLButtonElement>('[aria-label=Upvote]')!,
      down: () => page.querySelector<HTMLButtonElement>('[aria-label=Downvote]')!,
      /** The two counts as shown, such as "8 / 2". */
      counts: () => `${shown('up')} / ${shown('down')}`,
      heard,
      filled: (button: HTMLButtonElement) =>
        button.querySelector('app-icon')!.getAttribute('data-filled'),
      error: () => page.querySelector('[role=alert]')?.textContent.trim() ?? null,
    };
  }

  beforeEach(() => user.set({ id: 'u-1', username: 'sam' }));

  it('shows thumbs up and down with a count each', async () => {
    const { up, down, counts, heard, filled } = await open();
    expect(counts()).toBe('7 / 2');
    expect(heard('up')).toBe('7 upvotes');
    expect(heard('down')).toBe('2 downvotes');
    expect(up().querySelector('app-icon')!.getAttribute('data-icon')).toBe('thumb_up');
    expect(down().querySelector('app-icon')!.getAttribute('data-icon')).toBe('thumb_down');
    expect(filled(up())).toBe('false');
    expect(filled(down())).toBe('false');
  });

  it('shortens large counts on screen and keeps the exact number for screen readers', async () => {
    const { fixture, counts, heard } = await open();
    fixture.componentInstance.item.set({ id: 'p-1', upvotes: 1234, downvotes: 1, own_vote: null });
    await fixture.whenStable();
    expect(counts()).toBe('1.2K / 1');
    expect(heard('up')).toBe('1,234 upvotes');
    expect(heard('down')).toBe('1 downvote');
  });

  it('shows the vote at once and keeps what the API confirms', async () => {
    const { up, counts, filled, http, settle } = await open();
    up().click();
    await settle();
    expect(counts()).toBe('8 / 2');
    expect(up().getAttribute('aria-pressed')).toBe('true');
    expect(filled(up())).toBe('true');

    const call = http.expectOne('/api/posts/p-1/vote');
    expect(call.request.method).toBe('PUT');
    expect(call.request.body).toEqual({ value: 1 });
    // Someone else voted meanwhile.
    call.flush({ score: 7, upvotes: 10, downvotes: 3 });
    await settle();
    expect(counts()).toBe('10 / 3');
  });

  it('moves a switched vote from one count to the other', async () => {
    const { fixture, up, down, counts, filled, http, settle } = await open();
    fixture.componentInstance.item.set({ id: 'p-1', upvotes: 7, downvotes: 2, own_vote: -1 });
    await fixture.whenStable();

    up().click();
    await settle();
    expect(counts()).toBe('8 / 1');
    expect(filled(up())).toBe('true');
    expect(filled(down())).toBe('false');
    http.expectOne('/api/posts/p-1/vote').flush({ score: 7, upvotes: 8, downvotes: 1 });
    await settle();
    expect(counts()).toBe('8 / 1');
  });

  it('returns both counts to the previous state when the vote fails', async () => {
    const { fixture, up, down, counts, http, settle, error } = await open();
    fixture.componentInstance.item.set({ id: 'p-1', upvotes: 7, downvotes: 2, own_vote: 1 });
    await fixture.whenStable();

    down().click();
    await settle();
    expect(counts()).toBe('6 / 3');
    expect(down().getAttribute('aria-pressed')).toBe('true');

    http
      .expectOne('/api/posts/p-1/vote')
      .flush({ reason: 'community_banned' }, { status: 403, statusText: 'Forbidden' });
    await settle();
    expect(counts()).toBe('7 / 2');
    expect(down().getAttribute('aria-pressed')).toBe('false');
    expect(up().getAttribute('aria-pressed')).toBe('true');
    expect(error()).toBe('You are banned from this community.');
  });

  it('withdraws the vote with the same button', async () => {
    const { fixture, up, counts, filled, http, settle } = await open();
    fixture.componentInstance.item.set({ id: 'p-1', upvotes: 7, downvotes: 2, own_vote: 1 });
    await fixture.whenStable();
    up().click();
    await settle();
    expect(counts()).toBe('6 / 2');
    const call = http.expectOne('/api/posts/p-1/vote');
    expect(call.request.method).toBe('DELETE');
    call.flush({ score: 4, upvotes: 6, downvotes: 2 });
    await settle();
    expect(up().getAttribute('aria-pressed')).toBe('false');
    expect(filled(up())).toBe('false');
  });

  it('sends a change made during a request after it, one request at a time', async () => {
    const { up, down, counts, http, settle } = await open();
    up().click();
    await settle();
    down().click();
    await settle();
    expect(counts()).toBe('7 / 3');

    // Only the first request is out.
    http.expectOne('/api/posts/p-1/vote').flush({ score: 6, upvotes: 8, downvotes: 2 });
    await settle();
    const second = http.expectOne('/api/posts/p-1/vote');
    expect(second.request.body).toEqual({ value: -1 });
    second.flush({ score: 4, upvotes: 7, downvotes: 3 });
    await settle();
    expect(counts()).toBe('7 / 3');
    expect(down().getAttribute('aria-pressed')).toBe('true');
  });

  it('votes on comments under their own address', async () => {
    const { fixture, up, http, settle } = await open();
    fixture.componentInstance.target.set('comment');
    fixture.componentInstance.item.set({ id: 'c-1', upvotes: 0, downvotes: 0, own_vote: null });
    await fixture.whenStable();
    up().click();
    await settle();
    http.expectOne('/api/comments/c-1/vote').flush({ score: 1, upvotes: 1, downvotes: 0 });
  });

  it('sends guests to the login, and back afterwards', async () => {
    user.set(null);
    const { up, counts, http, settle } = await open();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?sort=top');
    up().click();
    await settle();
    expect(router.url).toBe('/auth/login?returnUrl=%2F%3Fsort%3Dtop');
    expect(counts()).toBe('7 / 2');
    http.expectNone('/api/posts/p-1/vote');
  });
});
