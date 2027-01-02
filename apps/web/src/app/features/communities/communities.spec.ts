import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, RESPONSE_INIT, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  CommunityDetailResponse,
  CommunityResponse,
  PostResponse,
} from '../../core/api/generated/models';
import { provideApi } from '../../core/api/provide-api';
import { Account } from '../../core/auth/account';
import { Session, SESSION_REQUEST } from '../../core/auth/session';
import { CommunityPage } from './community-page';
import { CreateCommunity } from './create-community';
import { Directory } from './directory';

@Component({ template: '' })
class Elsewhere {}

type Answer = [status: number, body: unknown];

function community(changes: Partial<CommunityDetailResponse> = {}): CommunityDetailResponse {
  return {
    id: 'c-1',
    creator_id: 'u-9',
    name: 'gardening',
    description: 'Plants\nand soil.',
    created_at: '2026-12-01T10:00:00.000Z',
    visibility: 'public',
    nsfw: false,
    allowed_post_types: ['text'],
    icon: null,
    banner: null,
    ...changes,
  };
}

const listed = (name: string, changes: Partial<CommunityResponse> = {}) =>
  community({ id: name, name, ...changes });

const POST: Partial<PostResponse> = {
  id: 'p-1',
  title: 'Tomatoes',
  content: 'Red ones',
  type: 'text',
  author_username: 'kim',
  community_name: 'gardening',
  created_at: '2026-12-01T10:00:00.000Z',
  edited_at: null,
  locked_at: null,
  pinned_at: null,
  upvotes: 1,
  downvotes: 0,
  own_vote: null,
  media: null,
  flair: null,
};

const PRIVATE: Answer = [403, { reason: 'private_community', community: 'gardening' }];

describe('community pages', () => {
  const user = signal<{ id: string; username: string } | null>(null);
  const settled = signal(true);
  const presumedGuest = signal(false);
  const createdCommunity = vi.fn();
  const response: ResponseInit = {};
  let answers: Record<string, Answer>;
  let sent: string[];

  beforeEach(() => {
    user.set(null);
    settled.set(true);
    presumedGuest.set(false);
    createdCommunity.mockClear();
    delete response.status;
    sent = [];
    answers = {
      'GET /communities/gardening': [200, community()],
      'GET /communities/gardening/rules': [
        200,
        { version: 1, items: [{ position: 1, title: 'Be kind', body: 'Always.' }] },
      ],
      'GET /communities/gardening/moderators': [
        200,
        {
          creator: { username: 'founder', role: 'creator' },
          items: Array.from({ length: 12 }, (_, i) => ({ username: `mod${i}`, role: 'moderator' })),
          total: 12,
        },
      ],
      'GET /communities/gardening/stats': [200, { member_count: 1234, post_count: 5 }],
      'GET /communities/gardening/posts': [200, { items: [POST], total: 1 }],
      'GET /communities/gardening/subscription': [200, { subscribed: false }],
      'GET /communities/gardening/join-requests/me': [404, {}],
    };
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'communities', component: Directory },
            { path: 'communities/:name', component: CommunityPage },
            { path: 'create-community', component: CreateCommunity },
            { path: '**', component: Elsewhere },
          ],
          withComponentInputBinding(),
        ),
        { provide: RESPONSE_INIT, useValue: response },
        { provide: Account, useValue: { createdCommunity } },
        {
          provide: Session,
          useValue: { user, settled, presumedGuest, restored: () => Promise.resolve() },
        },
      ],
    });
  });

  async function open(url: string) {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    const page = harness.routeNativeElement!;
    document.body.append(harness.fixture.nativeElement as HTMLElement);
    const http = TestBed.inject(HttpTestingController);
    // Answers what is asked, until nothing more is.
    const settle = async () => {
      for (let i = 0; i < 8; i++) {
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();
        for (const call of http.match(() => true)) {
          const { method, url: path, params, context } = call.request;
          const key = `${method} ${path.replace('/api', '')}`;
          const query = params.toString();
          const guest = context.get(SESSION_REQUEST) === null ? ' as guest' : '';
          sent.push(key + (query && `?${query}`) + guest);
          const [status, body] = answers[key] ?? [404, {}];
          call.flush(body as object, { status, statusText: String(status) });
        }
      }
    };
    await settle();
    const text = () => page.textContent.replace(/\s+/g, ' ');
    const button = (name: string) =>
      [...page.querySelectorAll('button')].find((it) => it.textContent.trim() === name);
    return { harness, page, settle, text, button };
  }

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  const robots = () => TestBed.inject(Meta).getTag('name="robots"')?.content;
  const canonical = () =>
    document.head.querySelector('link[rel=canonical]')?.getAttribute('href') ?? null;

  describe('directory', () => {
    beforeEach(() => {
      answers['GET /communities'] = [
        200,
        {
          items: [listed('gardening'), listed('secrets', { visibility: 'private', nsfw: true })],
          total: 41,
        },
      ];
    });

    it('lists the communities with who may join them', async () => {
      const { page } = await open('/communities');
      expect(sent).toEqual(['GET /communities?sort=new&page=1&limit=20']);
      const items = [...page.querySelectorAll('ol li')];
      expect(items).toHaveLength(2);
      expect(items[0].querySelector('a')?.getAttribute('href')).toBe('/communities/gardening');
      expect(items[0].querySelector('app-badge')).toBeNull();
      expect([...items[1].querySelectorAll('app-badge')].map((it) => it.textContent)).toEqual([
        'Private',
        'NSFW',
      ]);
      expect(robots()).toBeUndefined();
      expect(canonical()).toMatch(/\/communities$/);
    });

    it('takes search, order and page from the address', async () => {
      const { page, text } = await open('/communities?search=%20plants%20&sort=members&page=2');
      expect(sent).toEqual(['GET /communities?sort=members&page=2&limit=20&search=plants']);
      expect(page.querySelector('input')?.value).toBe('plants');
      expect(text()).toContain('41 communities found for “plants”.');
      expect(page.querySelector('[aria-current]')?.textContent).toBe('Members');
      expect(robots()).toBe('noindex');
    });

    it('counts unknown values as the default', async () => {
      await open('/communities?sort=size&page=-3');
      expect(sent).toEqual(['GET /communities?sort=new&page=1&limit=20']);
    });

    it('starts a search at the first page and keeps the order', async () => {
      const { page, settle } = await open('/communities?sort=name&page=2');
      page.querySelector('input')!.value = 'soil';
      page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await settle();
      expect(TestBed.inject(Router).url).toBe('/communities?sort=name&search=soil');
      expect(sent.at(-1)).toBe('GET /communities?sort=name&page=1&limit=20&search=soil');
    });

    it('says when nothing is found', async () => {
      answers['GET /communities'] = [200, { items: [], total: 0 }];
      const { text, page } = await open('/communities?search=nothing');
      expect(text()).toContain('0 communities found for “nothing”.');
      expect(page.querySelector('ol')).toBeNull();
    });
  });

  describe('page', () => {
    it('shows a guest what the community is about, its rules, moderators and posts', async () => {
      const { page, text } = await open('/communities/gardening');
      expect(page.querySelector('h1')?.textContent).toBe('gardening');
      expect(text()).toContain('Plants and soil.');
      expect(text()).toContain('1,234');
      expect(page.querySelector('.rules')?.textContent).toContain('Be kind');
      const people = [...page.querySelectorAll('.moderators a')].map((it) => it.textContent);
      expect(people).toHaveLength(11);
      expect(people[0]).toBe('founder');
      expect(text()).toContain('and 2 more');
      expect(page.querySelector('app-post-card h2')?.textContent.trim()).toBe('Tomatoes');
      // The name of the community is on the page already.
      expect(page.querySelector('app-post-card .community')).toBeNull();
      expect(page.querySelector('app-membership a')?.getAttribute('href')).toBe(
        '/auth/login?returnUrl=%2Fcommunities%2Fgardening',
      );
      expect(TestBed.inject(Title).getTitle()).toBe('gardening | Avenx.js Community');
      expect(TestBed.inject(Meta).getTag('name="description"')?.content).toBe('Plants and soil.');
      expect(canonical()).toMatch(/\/communities\/gardening$/);
      expect(response.status).toBeUndefined();
    });

    it('asks for the posts as the address says', async () => {
      await open('/communities/gardening?sort=top&time=week&page=2');
      expect(sent).toContain('GET /communities/gardening/posts?page=2&limit=20&sort=top&time=week');
    });

    it('answers an unknown community with 404', async () => {
      answers = {};
      const { page } = await open('/communities/nowhere');
      expect(page.querySelector('h1')?.textContent).toBe('Community not found');
      expect(response.status).toBe(404);
      expect(robots()).toBe('noindex');
      expect(sent).toHaveLength(1);
    });

    it('does not ask for the posts of a private community as a guest', async () => {
      answers['GET /communities/gardening'] = [200, community({ visibility: 'private' })];
      const { text } = await open('/communities/gardening');
      expect(sent).toEqual([
        'GET /communities/gardening as guest',
        'GET /communities/gardening/rules as guest',
      ]);
      expect(text()).toContain('This community is private.');
      expect(text()).not.toContain('Moderators');
      expect(TestBed.inject(Title).getTitle()).toBe('Private community | Avenx.js Community');
      expect(TestBed.inject(Meta).getTag('name="description"')).toBeNull();
      expect(robots()).toBe('noindex');
    });

    it('keeps an NSFW community out of previews and hides its pictures', async () => {
      const icon = { url: '/media/m-1/file' } as CommunityDetailResponse['icon'];
      answers['GET /communities/gardening'] = [200, community({ nsfw: true, icon, banner: icon })];
      const { page } = await open('/communities/gardening');
      expect(page.querySelector('img')).toBeNull();
      expect(TestBed.inject(Meta).getTag('name="description"')).toBeNull();
      expect(robots()).toBe('noindex');
    });

    it("keeps the guest's view from the server until the user's is there", async () => {
      settled.set(false);
      presumedGuest.set(true);
      const { page, settle } = await open('/communities/gardening');
      expect(sent).toContain('GET /communities/gardening/posts?page=1&limit=20&sort=new as guest');
      const before = sent.length;
      settled.set(true);
      presumedGuest.set(false);
      user.set({ id: 'u-1', username: 'sam' });
      TestBed.tick();
      expect(page.querySelector('app-post-card')).not.toBeNull();
      expect(page.querySelector('app-loading-state')).toBeNull();
      await settle();
      expect(sent.slice(before).sort()).toEqual([
        'GET /communities/gardening/moderators?limit=100',
        'GET /communities/gardening/posts?page=1&limit=20&sort=new',
        'GET /communities/gardening/stats',
        'GET /communities/gardening/subscription',
      ]);
    });
  });

  describe('membership', () => {
    beforeEach(() => user.set({ id: 'u-1', username: 'sam' }));

    it('joins and leaves a public community with the same button', async () => {
      const { button, settle, text } = await open('/communities/gardening');
      const join = button('Join')!;
      answers['POST /communities/gardening/subscribe'] = [204, null];
      answers['DELETE /communities/gardening/subscribe'] = [204, null];
      join.click();
      await settle();
      expect(sent).toContain('POST /communities/gardening/subscribe');
      expect(text()).toContain('You are a member.');
      expect(button('Leave')).toBe(join);
      join.click();
      await settle();
      expect(sent).toContain('DELETE /communities/gardening/subscribe');
      expect(button('Join')).toBe(join);
    });

    it('says why joining failed', async () => {
      const { button, settle, page } = await open('/communities/gardening');
      answers['POST /communities/gardening/subscribe'] = [403, { reason: 'community_banned' }];
      button('Join')!.click();
      await settle();
      expect(page.querySelector('[role=alert]')?.textContent).toContain('You are banned');
      expect(button('Join')).toBeDefined();
    });

    it('asks the moderators of a private community, and shows it to members', async () => {
      answers['GET /communities/gardening'] = [200, community({ visibility: 'private' })];
      for (const path of ['posts', 'moderators', 'stats']) {
        answers[`GET /communities/gardening/${path}`] = PRIVATE;
      }
      const { button, settle, text, page } = await open('/communities/gardening');
      expect(text()).toContain('This community is private.');
      expect(page.querySelector('[role=alert]')).toBeNull();
      expect(button('Join')).toBeUndefined();

      answers['POST /communities/gardening/join-requests'] = [201, { status: 'pending' }];
      button('Ask to join')!.click();
      await settle();
      document
        .querySelector('#join-request')!
        .dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await settle();
      expect(text()).toContain('You have asked to join.');
      expect(button('Ask to join')).toBeUndefined();
      expect(document.activeElement).toBe(page.querySelector('app-membership .status'));
    });

    it('lets the creator of a restricted community join without a request', async () => {
      user.set({ id: 'u-9', username: 'founder' });
      answers['GET /communities/gardening'] = [200, community({ visibility: 'restricted' })];
      const { button, text } = await open('/communities/gardening');
      expect(button('Join')).toBeDefined();
      expect(text()).toContain('You created this community.');
    });

    it('lets a moderator of a restricted community join without a request', async () => {
      user.set({ id: 'u-7', username: 'mod11' });
      answers['GET /communities/gardening'] = [200, community({ visibility: 'restricted' })];
      const { button } = await open('/communities/gardening');
      expect(button('Join')).toBeDefined();
    });

    it('asks before leaving where coming back needs a request', async () => {
      answers['GET /communities/gardening'] = [200, community({ visibility: 'restricted' })];
      answers['GET /communities/gardening/subscription'] = [200, { subscribed: true }];
      answers['DELETE /communities/gardening/subscribe'] = [204, null];
      const { button, settle } = await open('/communities/gardening');
      button('Leave')!.click();
      await settle();
      expect(sent.some((it) => it.startsWith('DELETE'))).toBe(false);
      document.querySelector<HTMLButtonElement>('[role=dialog] button.danger')!.click();
      await settle();
      expect(sent).toContain('DELETE /communities/gardening/subscribe');
      expect(button('Ask to join')).toBeDefined();
    });
  });

  describe('creating', () => {
    async function openForm(name: string) {
      user.set({ id: 'u-1', username: 'sam' });
      const opened = await open('/create-community');
      const field = opened.page.querySelector<HTMLInputElement>('#community-name')!;
      field.value = name;
      field.dispatchEvent(new Event('input'));
      const submit = async () => {
        opened.page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
        await opened.settle();
      };
      return { ...opened, submit };
    }

    it('creates the community and opens it', async () => {
      answers['POST /communities'] = [201, community()];
      const { submit } = await openForm(' gardening ');
      await submit();
      expect(TestBed.inject(Router).url).toBe('/communities/gardening');
      expect(createdCommunity).toHaveBeenCalledOnce();
    });

    it('refuses an invalid name without asking the API', async () => {
      const { submit, text } = await openForm('two words');
      await submit();
      expect(sent).toEqual([]);
      expect(text()).toContain('Use 1 to 50 letters, digits, underscores or hyphens.');
    });

    it.each([
      [409, 'gardening is already taken.'],
      [400, 'gardening cannot be used.'],
    ])('explains the answer %i', async (status, message) => {
      answers['POST /communities'] = [status, {}];
      const { submit, page } = await openForm('gardening');
      await submit();
      expect(page.querySelector('[role=alert]')?.textContent).toContain(message);
      expect(TestBed.inject(Router).url).toBe('/create-community');
    });
  });

  it('links signed-in readers from a community page to create a post there', async () => {
    const opened = await open('/communities/gardening');
    expect(opened.page.querySelector('a[href^="/create-post"]')).toBeNull();

    user.set({ id: 'u-1', username: 'sam' });
    await opened.settle();
    const createLink = opened.page.querySelector<HTMLAnchorElement>('a[href^="/create-post"]');
    expect(createLink?.getAttribute('href')).toBe('/create-post?community=gardening');
  });
});
