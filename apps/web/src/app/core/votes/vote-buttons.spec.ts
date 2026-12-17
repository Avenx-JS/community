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
  readonly item = signal<Votable>({ id: 'p-1', score: 5, own_vote: null });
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
    return {
      fixture,
      http,
      settle,
      up: () => page.querySelector<HTMLButtonElement>('[aria-label=Upvote]')!,
      down: () => page.querySelector<HTMLButtonElement>('[aria-label=Downvote]')!,
      score: () => page.querySelector('.score')!.textContent.trim(),
      error: () => page.querySelector('[role=alert]')?.textContent.trim() ?? null,
    };
  }

  beforeEach(() => user.set({ id: 'u-1', username: 'sam' }));

  it('shows the vote at once and keeps what the API confirms', async () => {
    const { up, score, http, settle } = await open();
    up().click();
    await settle();
    expect(score()).toBe('6 points');
    expect(up().getAttribute('aria-pressed')).toBe('true');

    const call = http.expectOne('/api/posts/p-1/vote');
    expect(call.request.method).toBe('PUT');
    expect(call.request.body).toEqual({ value: 1 });
    // Someone else voted meanwhile.
    call.flush({ score: 8 });
    await settle();
    expect(score()).toBe('8 points');
  });

  it('returns to the previous state when the vote fails', async () => {
    const { fixture, up, down, score, http, settle, error } = await open();
    fixture.componentInstance.item.set({ id: 'p-1', score: 5, own_vote: 1 });
    await fixture.whenStable();

    down().click();
    await settle();
    expect(score()).toBe('3 points');
    expect(down().getAttribute('aria-pressed')).toBe('true');

    http
      .expectOne('/api/posts/p-1/vote')
      .flush({ reason: 'community_banned' }, { status: 403, statusText: 'Forbidden' });
    await settle();
    expect(score()).toBe('5 points');
    expect(down().getAttribute('aria-pressed')).toBe('false');
    expect(up().getAttribute('aria-pressed')).toBe('true');
    expect(error()).toBe('You are banned from this community.');
  });

  it('withdraws the vote with the same button', async () => {
    const { fixture, up, score, http, settle } = await open();
    fixture.componentInstance.item.set({ id: 'p-1', score: 5, own_vote: 1 });
    await fixture.whenStable();
    up().click();
    await settle();
    expect(score()).toBe('4 points');
    const call = http.expectOne('/api/posts/p-1/vote');
    expect(call.request.method).toBe('DELETE');
    call.flush({ score: 4 });
    await settle();
    expect(up().getAttribute('aria-pressed')).toBe('false');
  });

  it('sends a change made during a request after it, one request at a time', async () => {
    const { up, down, score, http, settle } = await open();
    up().click();
    await settle();
    down().click();
    await settle();
    expect(score()).toBe('4 points');

    // Only the first request is out.
    http.expectOne('/api/posts/p-1/vote').flush({ score: 6 });
    await settle();
    const second = http.expectOne('/api/posts/p-1/vote');
    expect(second.request.body).toEqual({ value: -1 });
    second.flush({ score: 4 });
    await settle();
    expect(score()).toBe('4 points');
    expect(down().getAttribute('aria-pressed')).toBe('true');
  });

  it('votes on comments under their own address', async () => {
    const { fixture, up, http, settle } = await open();
    fixture.componentInstance.target.set('comment');
    fixture.componentInstance.item.set({ id: 'c-1', score: 0, own_vote: null });
    await fixture.whenStable();
    up().click();
    await settle();
    http.expectOne('/api/comments/c-1/vote').flush({ score: 1 });
  });

  it('sends guests to the login, and back afterwards', async () => {
    user.set(null);
    const { up, score, http, settle } = await open();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?sort=top');
    up().click();
    await settle();
    expect(router.url).toBe('/auth/login?returnUrl=%2F%3Fsort%3Dtop');
    expect(score()).toBe('5 points');
    http.expectNone('/api/posts/p-1/vote');
  });
});
