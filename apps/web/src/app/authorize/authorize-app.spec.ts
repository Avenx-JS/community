import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { API_BASE_URL } from '../api';
import { AuthorizeApp, callbackUrl, readAppRequest } from './authorize-app';

const CHALLENGE = 'a'.repeat(43);
const QUERY = {
  client_id: 'avenx-vscode',
  redirect_uri: 'vscode://avenx-js.avenx/auth',
  state: 'xyz',
  code_challenge: CHALLENGE,
  code_challenge_method: 'S256',
};

describe('readAppRequest', () => {
  it('reads a complete request', () => {
    expect(readAppRequest(QUERY)).toEqual({
      clientId: 'avenx-vscode',
      redirectUri: 'vscode://avenx-js.avenx/auth',
      state: 'xyz',
      codeChallenge: CHALLENGE,
    });
  });

  it.each([
    ['an unknown client', { client_id: 'other' }],
    ['no state', { state: undefined }],
    ['no redirect', { redirect_uri: undefined }],
    ['a short challenge', { code_challenge: 'abc' }],
    ['the plain method', { code_challenge_method: 'plain' }],
  ])('refuses %s', (_, change) => {
    expect(readAppRequest({ ...QUERY, ...change })).toBeNull();
  });
});

describe('callbackUrl', () => {
  it('appends code and state, encoded', () => {
    expect(callbackUrl({ code: 'c+1', redirect_uri: 'vscode://avenx-js.avenx/auth' }, 'a b')).toBe(
      'vscode://avenx-js.avenx/auth?code=c%2B1&state=a+b',
    );
  });
});

describe('AuthorizeApp', () => {
  function create(query: Record<string, string>) {
    TestBed.configureTestingModule({
      imports: [AuthorizeApp],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParams: query } } },
        { provide: API_BASE_URL, useValue: 'http://api.test' },
      ],
    });
    const fixture = TestBed.createComponent(AuthorizeApp);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('asks to sign in for a valid request', () => {
    const page = create(QUERY);
    expect(page.querySelector('h1')?.textContent).toContain('Sign in');
    expect(page.textContent).toContain('Avenx for VS Code');
  });

  it('explains an invalid link', () => {
    const page = create({ ...QUERY, code_challenge: 'x' });
    expect(page.querySelector('h1')?.textContent).toContain('Invalid sign-in link');
  });
});
