import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideApi } from '../api/provide-api';
import { Session } from '../auth/session';
import { VoteButtons } from '../votes/vote-buttons';
import { RulesDialog } from './rules-dialog';

@Component({
  imports: [RulesDialog, VoteButtons],
  template: `
    <app-vote-buttons target="post" label="First" [item]="first" />
    <app-vote-buttons target="post" label="Second" [item]="second" />
    <app-rules-dialog />
  `,
})
class Host {
  readonly first = { id: 'p-1', upvotes: 5, downvotes: 0, own_vote: null };
  readonly second = { id: 'p-2', upvotes: 7, downvotes: 0, own_vote: null };
}

@Component({ template: '' })
class Empty {}

const RULES = '/api/communities/gardening/rules';
const ACCEPTANCE = `${RULES}/acceptance`;

const version = (number: number, ...titles: string[]) => ({
  version: number,
  published_at: '2026-12-01T10:00:00.000Z',
  items: titles.map((title, index) => ({
    title,
    body: index === 0 ? '<b>No</b>\ninsults.' : null,
    position: index + 1,
  })),
});

describe('RulesDialog', () => {
  const user = signal<{ id: string; username: string } | null>(null);

  beforeEach(() => {
    user.set({ id: 'u-1', username: 'sam' });
    // jsdom has the element, but not these methods.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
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
  });
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    document.querySelector('[data-host]')?.remove();
  });

  async function open() {
    const fixture = TestBed.createComponent(Host);
    const page = fixture.nativeElement as HTMLElement;
    page.dataset['host'] = '';
    // Only elements in the document can have the focus.
    document.body.append(page);
    const http = TestBed.inject(HttpTestingController);
    // Not whenStable: it would wait for the requests that the test answers.
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();
      }
    };
    const dialog = page.querySelector('dialog')!;
    const votes = [...page.querySelectorAll<HTMLElement>('app-vote-buttons')];
    const press = async (label: string) => {
      [...dialog.querySelectorAll('button')]
        .find((button) => button.textContent.trim() === label)!
        .click();
      await settle();
    };
    const vote = async (index = 0) => {
      votes[index].querySelector<HTMLButtonElement>('[aria-label=Upvote]')!.click();
      await settle();
    };
    const refuse = async (id = 'p-1', community = 'gardening') => {
      http
        .expectOne(`/api/posts/${id}/vote`)
        .flush(
          { reason: 'community_rules_not_accepted', community, current_version: 1 },
          { status: 403, statusText: 'Forbidden' },
        );
      await settle();
    };
    await settle();
    return {
      http,
      dialog,
      settle,
      press,
      vote,
      refuse,
      text: () => dialog.textContent.replace(/\s+/g, ' '),
      rules: () => [...dialog.querySelectorAll('h3')].map((heading) => heading.textContent),
      /** The upvotes shown on the given post. */
      upvotes: (index = 0) =>
        votes[index].querySelector('.count[data-kind=up] [aria-hidden=true]')!.textContent.trim(),
      voteError: (index = 0) =>
        votes[index].querySelector('[role=alert]')?.textContent.trim() ?? null,
    };
  }

  it('shows the rules after a refusal, and repeats the vote once they are accepted', async () => {
    const { http, dialog, settle, vote, refuse, press, rules, text, upvotes, voteError } =
      await open();
    expect(dialog.open).toBe(false);
    await vote();
    await refuse();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('h2')?.textContent).toBe('Rules of gardening');
    expect(dialog.querySelector('[role=status]')?.textContent).toContain('Loading the rules');

    http.expectOne(RULES).flush(version(3, 'Be kind', 'Stay on topic'));
    await settle();
    expect(rules()).toEqual(['Be kind', 'Stay on topic']);
    // What moderators wrote is text.
    expect(dialog.querySelector('b')).toBeNull();
    expect(text()).toContain('<b>No</b> insults.');

    await press('Accept the rules');
    const call = http.expectOne(ACCEPTANCE);
    expect(call.request.method).toBe('POST');
    expect(call.request.body).toEqual({ version: 3 });
    call.flush({}, { status: 201, statusText: 'Created' });
    await settle();
    expect(dialog.open).toBe(false);

    const repeated = http.expectOne('/api/posts/p-1/vote');
    expect(repeated.request.body).toEqual({ value: 1 });
    repeated.flush({ score: 6, upvotes: 6, downvotes: 0 });
    await settle();
    expect(upvotes()).toBe('6');
    expect(voteError()).toBeNull();
  });

  it('takes the vote back when the user does not accept, and asks again next time', async () => {
    const { http, dialog, settle, vote, refuse, press, upvotes, voteError } = await open();
    await vote();
    await refuse();
    http.expectOne(RULES).flush(version(1, 'Be kind'));
    await settle();
    await press('Not now');
    expect(dialog.open).toBe(false);
    expect(upvotes()).toBe('5');
    expect(voteError()).toBe('You have to accept the rules of this community first.');

    await vote();
    await refuse();
    expect(dialog.open).toBe(true);
    http.expectOne(RULES).flush(version(1, 'Be kind'));
    await settle();
    // Escape: the browser closes the dialog and reports only this.
    dialog.close();
    await settle();
    expect(upvotes()).toBe('5');
  });

  it('shows a version published in the meantime instead of accepting it unread', async () => {
    const { http, dialog, settle, vote, refuse, press, rules } = await open();
    await vote();
    await refuse();
    http.expectOne(RULES).flush(version(1, 'Be kind'));
    await settle();
    await press('Accept the rules');
    http.expectOne(ACCEPTANCE).flush({}, { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne(RULES).flush(version(2, 'Be kind', 'No advertising'));
    await settle();
    expect(dialog.open).toBe(true);
    expect(rules()).toEqual(['Be kind', 'No advertising']);
    expect(document.activeElement?.textContent).toContain('The rules have changed');

    await press('Accept the rules');
    const second = http.expectOne(ACCEPTANCE);
    expect(second.request.body).toEqual({ version: 2 });
    second.flush({}, { status: 201, statusText: 'Created' });
    await settle();
    http.expectOne('/api/posts/p-1/vote').flush({ score: 6, upvotes: 6, downvotes: 0 });
  });

  it('reports a failure in the dialog, and lets the user try again', async () => {
    const { http, dialog, settle, vote, refuse, press, rules } = await open();
    const failed = { status: 503, statusText: 'Unavailable' };
    const alert = () => dialog.querySelector('[role=alert]')?.textContent;
    await vote();
    await refuse();
    http.expectOne(RULES).flush({}, failed);
    await settle();
    expect(alert()).toContain('Something went wrong');

    await press('Try again');
    http.expectOne(RULES).flush(version(1, 'Be kind'));
    await settle();
    await press('Accept the rules');
    http.expectOne(ACCEPTANCE).flush({}, failed);
    await settle();
    expect(alert()).toContain('Something went wrong');
    expect(rules()).toEqual(['Be kind']);

    await press('Accept the rules');
    expect(alert()).toBeUndefined();
    http.expectOne(ACCEPTANCE).flush({});
    await settle();
    http.expectOne('/api/posts/p-1/vote').flush({ score: 6, upvotes: 6, downvotes: 0 });
  });

  it('asks once for two votes in the same community, and not for a second one', async () => {
    const { http, settle, vote, refuse, press, voteError } = await open();
    await vote(0);
    await vote(1);
    await refuse('p-1');
    await refuse('p-2');
    http.expectOne(RULES).flush(version(1, 'Be kind'));
    await settle();
    await press('Not now');
    expect([voteError(0), voteError(1)]).not.toContain(null);

    await vote(0);
    await vote(1);
    await refuse('p-1');
    await refuse('p-2', 'cooking');
    expect(voteError(1)).not.toBeNull();
    http.expectOne(RULES).flush(version(1, 'Be kind'));
    await settle();
    await press('Accept the rules');
    http.expectOne(ACCEPTANCE).flush({});
    await settle();
    http.expectOne('/api/posts/p-1/vote').flush({ score: 6, upvotes: 6, downvotes: 0 });
  });

  it.each([
    ['another user signs in', () => user.set({ id: 'u-2', username: 'kim' })],
    ['the page changes', () => TestBed.inject(Router).navigateByUrl('/elsewhere')],
  ])('closes without accepting when %s', async (_, happen) => {
    const { http, dialog, settle, vote, refuse, upvotes } = await open();
    await vote();
    await refuse();
    http.expectOne(RULES).flush(version(1, 'Be kind'));
    await settle();
    void happen();
    await settle();
    expect(dialog.open).toBe(false);
    expect(upvotes()).toBe('5');
  });

  it('does not vote when the dialog was closed while accepting', async () => {
    const { http, settle, vote, refuse, press, upvotes } = await open();
    await vote();
    await refuse();
    http.expectOne(RULES).flush(version(1, 'Be kind'));
    await settle();
    await press('Accept the rules');
    const call = http.expectOne(ACCEPTANCE);
    await press('Not now');
    call.flush({});
    await settle();
    expect(upvotes()).toBe('5');
  });
});
