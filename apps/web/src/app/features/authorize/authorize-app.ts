import { DOCUMENT } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { Router } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { appAuthorizationAuthorize } from '../../core/api/generated/fn/auth/app-authorization-authorize';
import { AppAuthorizationResponse } from '../../core/api/generated/models/app-authorization-response';
import { Session } from '../../core/auth/session';
import { describeError } from '../../core/errors/describe-error';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';

// Apps this page signs in, by client_id. The API decides which redirect URIs
// each one may use; this only names the app to the user.
const APP_NAMES: Readonly<Record<string, string>> = {
  'avenx-vscode': 'Avenx for VS Code',
};

export interface AppRequest {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

/**
 * The query the app opened this page with, or null when it lacks something
 * the API needs. PKCE S256 only.
 */
export function readAppRequest(params: {
  clientId?: string;
  redirectUri?: string;
  state?: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
}): AppRequest | null {
  const clientId = params.clientId ?? 'avenx-vscode';
  const { redirectUri, state, codeChallenge } = params;
  if (
    !APP_NAMES[clientId] ||
    !redirectUri ||
    !state ||
    state.length > 256 ||
    !codeChallenge ||
    !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge) ||
    (params.codeChallengeMethod ?? 'S256') !== 'S256'
  ) {
    return null;
  }
  return { clientId, redirectUri, state, codeChallenge };
}

/** Where the browser hands the code to the app. */
export function callbackUrl(authorization: AppAuthorizationResponse, state: string): string {
  const separator = authorization.redirect_uri.includes('?') ? '&' : '?';
  const query = new URLSearchParams({ code: authorization.code, state });
  return `${authorization.redirect_uri}${separator}${query}`;
}

/**
 * /authorize/vscode: a native app (the Avenx VS Code extension) sends the
 * user here to sign in (apps/api/README.md, "Signing a native app in through
 * the browser"). Guests sign in first and come back. On approval the API
 * issues a single-use code for the app's registered redirect URI, and the
 * browser hands it over; the app exchanges it for a session of its own.
 */
@Component({
  selector: 'app-authorize-app',
  imports: [MatButton, ErrorState],
  template: `
    @if (!request()) {
      <h1>This sign-in link is not valid</h1>
      <p>It is incomplete or was not opened by a known app. Start signing in again from the app.</p>
    } @else if (target(); as link) {
      <h1>You are signed in to {{ appName() }}</h1>
      <p role="status">
        Return to {{ appName() }}. If your browser asks, allow it to open the app.
      </p>
      <p>
        <a [href]="link">Open {{ appName() }} again</a>
      </p>
    } @else {
      <h1>Allow {{ appName() }}?</h1>
      <p>
        {{ appName() }} wants to use your account <strong>{{ username() }}</strong>. It gets a
        session of its own, which you can end under your sessions at any time. It never sees your
        password.
      </p>
      @if (error(); as description) {
        <app-error-state [error]="description" [retryable]="false" />
      }
      <div class="actions">
        <button matButton="outlined" type="button" [disabled]="busy()" (click)="cancel()">
          Cancel
        </button>
        <button matButton="filled" type="button" [disabled]="busy()" (click)="approve()">
          Allow
        </button>
      </div>
    }
  `,
  styles: `
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-2);
    }
  `,
  host: { class: 'narrow-page stack' },
})
export class AuthorizeApp {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly session = inject(Session);
  private readonly document = inject(DOCUMENT);

  // From the query string, by withComponentInputBinding.
  readonly client_id = input<string>();
  readonly redirect_uri = input<string>();
  readonly state = input<string>();
  readonly code_challenge = input<string>();
  readonly code_challenge_method = input<string>();

  protected readonly request = computed(() =>
    readAppRequest({
      clientId: this.client_id(),
      redirectUri: this.redirect_uri(),
      state: this.state(),
      codeChallenge: this.code_challenge(),
      codeChallengeMethod: this.code_challenge_method(),
    }),
  );
  protected readonly appName = computed(() => APP_NAMES[this.request()?.clientId ?? ''] ?? '');
  protected readonly username = computed(() => this.session.user()?.username ?? '');
  protected readonly busy = signal(false);
  protected readonly error = signal<ErrorDescription | null>(null);
  protected readonly target = signal<string | null>(null);

  protected async approve(): Promise<void> {
    const request = this.request();
    if (!request || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const authorization = await this.api.invoke(appAuthorizationAuthorize, {
        body: {
          client_id: request.clientId,
          redirect_uri: request.redirectUri,
          code_challenge: request.codeChallenge,
          code_challenge_method: 'S256',
        },
      });
      const link = callbackUrl(authorization, request.state);
      this.target.set(link);
      this.open(link);
    } catch (error) {
      this.error.set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected cancel(): void {
    void this.router.navigateByUrl('/');
  }

  /** Hands the code to the app: the browser asks to open it. */
  protected open(link: string): void {
    this.document.location.assign(link);
  }
}
