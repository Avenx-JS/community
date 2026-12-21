import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideApi } from '../../core/api/provide-api';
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
  const read = (query: Record<string, string | undefined>) =>
    readAppRequest({
      clientId: query['client_id'],
      redirectUri: query['redirect_uri'],
      state: query['state'],
      codeChallenge: query['code_challenge'],
      codeChallengeMethod: query['code_challenge_method'],
    });

  it('reads a complete request', () => {
    expect(read(QUERY)).toEqual({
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
    expect(read({ ...QUERY, ...change })).toBeNull();
  });
});

describe('callbackUrl', () => {
  it('appends code and state, encoded', () => {
    expect(
      callbackUrl(
        { code: 'c+1', redirect_uri: 'vscode://avenx-js.avenx/auth', expires_in: 300 },
        'a b',
      ),
    ).toBe('vscode://avenx-js.avenx/auth?code=c%2B1&state=a+b');
  });
});

describe('AuthorizeApp', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideApi(), provideHttpClientTesting(), provideRouter([])],
    });
  });

  async function open(query: Record<string, string>) {
    const fixture = TestBed.createComponent(AuthorizeApp);
    for (const [name, value] of Object.entries(query)) {
      fixture.componentRef.setInput(name, value);
    }
    const opened: string[] = [];
    (fixture.componentInstance as unknown as { open: (link: string) => void }).open = (link) =>
      opened.push(link);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    return {
      page,
      opened,
      http: TestBed.inject(HttpTestingController),
      text: () => page.textContent.replace(/\s+/g, ' '),
      click: (label: string) =>
        [...page.querySelectorAll('button')]
          .find((button) => button.textContent.trim() === label)!
          .click(),
      settle: async () => {
        await new Promise((resolve) => setTimeout(resolve));
        await fixture.whenStable();
      },
    };
  }

  it('asks for approval and hands the code to the app', async () => {
    const { text, click, http, settle, opened, page } = await open(QUERY);
    expect(text()).toContain('Allow Avenx for VS Code?');

    click('Allow');
    const call = http.expectOne('/api/auth/app-authorizations');
    expect(call.request.body).toEqual({
      client_id: 'avenx-vscode',
      redirect_uri: 'vscode://avenx-js.avenx/auth',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
    });
    call.flush({ code: 'the-code', redirect_uri: 'vscode://avenx-js.avenx/auth', expires_in: 300 });
    await settle();

    expect(opened).toEqual(['vscode://avenx-js.avenx/auth?code=the-code&state=xyz']);
    expect(page.querySelector('[role=status]')?.textContent).toContain(
      'Return to Avenx for VS Code',
    );
  });

  it('explains a refused request and stays on the page', async () => {
    const { click, http, settle, opened, page } = await open(QUERY);
    click('Allow');
    http
      .expectOne('/api/auth/app-authorizations')
      .flush(
        { message: 'redirect_uri is not registered' },
        { status: 400, statusText: 'Bad Request' },
      );
    await settle();
    expect(opened).toEqual([]);
    expect(page.querySelector('app-error-state')).not.toBeNull();
  });

  it('explains an incomplete link without asking the API', async () => {
    const { text, http } = await open({ ...QUERY, code_challenge: 'x' });
    expect(text()).toContain('This sign-in link is not valid');
    http.verify();
  });
});
