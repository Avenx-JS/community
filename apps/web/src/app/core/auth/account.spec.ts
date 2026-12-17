import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideApi } from '../api/provide-api';
import { Account } from './account';
import { Session } from './session';

describe('Account', () => {
  const sam = { id: 'u-1', username: 'sam' };
  const kim = { id: 'u-2', username: 'kim' };

  function setUp() {
    const user = signal<typeof sam | null>(sam);
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        { provide: Session, useValue: { user } },
      ],
    });
    const account = TestBed.inject(Account);
    TestBed.tick();
    const http = TestBed.inject(HttpTestingController);
    return {
      user,
      account,
      profile: () => http.expectOne('/api/users/me'),
      communities: (username = 'sam') =>
        http.expectOne((request) => request.url === `/api/users/${username}/communities`),
      http,
    };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const list = (total: number, ...roles: string[]) => ({
    items: roles.map((role) => ({ name: 'n', description: null, role })),
    total,
    page: 1,
    limit: 100,
  });

  it.each([
    ['admin', true],
    ['moderator', false],
    ['user', false],
  ])('takes the platform role %s as administrator: %s', async (role, expected) => {
    const { account, profile, communities } = setUp();
    expect(account.isAdmin()).toBe(false);
    profile().flush({ role });
    communities().flush(list(0));
    await settle();
    expect(account.isAdmin()).toBe(expected);
    expect(account.moderates()).toBe(false);
  });

  it.each(['creator', 'moderator'])('looks for a community as %s on every page', async (role) => {
    const { account, communities } = setUp();
    communities().flush(list(101, 'contributor'));
    await settle();
    expect(account.moderates()).toBe(false);
    const second = communities();
    expect(second.request.params.get('page')).toBe('2');
    second.flush(list(101, role));
    await settle();
    expect(account.moderates()).toBe(true);
  });

  it('never shows the powers of one user to the next', async () => {
    const { user, account, profile, communities } = setUp();
    const late = communities();
    profile().flush({ role: 'admin' });
    await settle();
    expect(account.isAdmin()).toBe(true);

    user.set(kim);
    TestBed.tick();
    expect(account.isAdmin()).toBe(false);
    late.flush(list(1, 'creator'));
    await settle();
    expect(account.moderates()).toBe(false);

    user.set(null);
    TestBed.tick();
    expect(account.profile()).toBeNull();
  });

  it('counts as without powers when loading fails', async () => {
    const { account, profile, communities } = setUp();
    profile().flush({}, { status: 500, statusText: 'Error' });
    communities().flush({}, { status: 500, statusText: 'Error' });
    await settle();
    expect(account.isAdmin()).toBe(false);
    expect(account.moderates()).toBe(false);
  });
});
