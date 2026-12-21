import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { API_BASE_URL, ApiError, postJson, type AppAuthorization, type AuthTokens } from '../api';

// Apps this page signs in, by client_id. The API decides which redirect URIs
// each one may use; this only names the app to the user.
const APP_NAMES: Record<string, string> = {
  'avenx-vscode': 'Avenx for VS Code',
};

type Step = 'invalid' | 'login' | 'consent' | 'done';

export interface AppRequest {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

// The query string the app opened this page with, or null when it lacks
// something the API needs. PKCE S256 only.
export function readAppRequest(params: Record<string, string | undefined>): AppRequest | null {
  const clientId = params['client_id'] ?? 'avenx-vscode';
  const redirectUri = params['redirect_uri'];
  const state = params['state'];
  const codeChallenge = params['code_challenge'];
  if (
    !APP_NAMES[clientId] ||
    !redirectUri ||
    !state ||
    state.length > 256 ||
    !codeChallenge ||
    !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge) ||
    (params['code_challenge_method'] ?? 'S256') !== 'S256'
  ) {
    return null;
  }
  return { clientId, redirectUri, state, codeChallenge };
}

export function callbackUrl(authorization: AppAuthorization, state: string): string {
  const separator = authorization.redirect_uri.includes('?') ? '&' : '?';
  const query = new URLSearchParams({ code: authorization.code, state });
  return `${authorization.redirect_uri}${separator}${query}`;
}

// /authorize/vscode: a native app (the Avenx VS Code extension) sends the
// user here to sign in. The user signs in, approves, and the browser hands a
// single-use code to the app's redirect URI. The page's own session is only a
// means to that end and is logged out again at once; the app gets a session
// of its own when it exchanges the code.
@Component({
  selector: 'app-authorize-app',
  imports: [FormsModule],
  templateUrl: './authorize-app.html',
  styleUrl: './authorize-app.scss',
})
export class AuthorizeApp {
  private readonly apiBaseUrl = inject(API_BASE_URL);
  private readonly request = readAppRequest(inject(ActivatedRoute).snapshot.queryParams);
  private session: AuthTokens | null = null;

  protected readonly appName = APP_NAMES[this.request?.clientId ?? ''] ?? '';
  protected readonly step = signal<Step>(this.request ? 'login' : 'invalid');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly username = signal('');
  protected readonly redirectTarget = signal<string | null>(null);

  protected identifier = '';
  protected password = '';

  protected async signIn(): Promise<void> {
    await this.run(async () => {
      this.session = await postJson<AuthTokens>(this.apiBaseUrl, '/auth/login', {
        identifier: this.identifier.trim(),
        password: this.password,
      });
      this.password = '';
      this.username.set(this.session.user.username);
      this.step.set('consent');
    });
  }

  protected async approve(): Promise<void> {
    const request = this.request;
    const session = this.session;
    if (!request || !session) {
      return;
    }
    await this.run(async () => {
      const authorization = await postJson<AppAuthorization>(
        this.apiBaseUrl,
        '/auth/app-authorizations',
        {
          client_id: request.clientId,
          redirect_uri: request.redirectUri,
          code_challenge: request.codeChallenge,
          code_challenge_method: 'S256',
        },
        session.accessToken,
      );
      await this.endPageSession();
      const target = callbackUrl(authorization, request.state);
      this.redirectTarget.set(target);
      this.step.set('done');
      window.location.assign(target);
    });
  }

  protected async cancel(): Promise<void> {
    await this.endPageSession();
    this.identifier = '';
    this.password = '';
    this.step.set(this.request ? 'login' : 'invalid');
  }

  private async endPageSession(): Promise<void> {
    const session = this.session;
    this.session = null;
    if (!session) {
      return;
    }
    try {
      await postJson(this.apiBaseUrl, '/auth/logout', undefined, session.accessToken);
    } catch {
      // The token expires in 15 minutes anyway.
    }
  }

  private async run(task: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await task();
    } catch (error) {
      this.error.set(
        error instanceof ApiError
          ? error.status === 401
            ? 'Wrong username, email or password.'
            : error.message
          : 'The community server cannot be reached.',
      );
    } finally {
      this.busy.set(false);
    }
  }
}
