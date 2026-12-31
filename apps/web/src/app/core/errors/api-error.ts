import { HttpErrorResponse } from '@angular/common/http';

export interface AccountRestriction {
  type: 'suspension' | 'ban';
  /** End of a temporary suspension; null without an end. */
  expiresAt: string | null;
  /** Needed to appeal. Only sign-in and refresh return it, a 403 does not. */
  id: string | null;
}

interface Refusal {
  /** Machine-readable cause, such as `community_banned`; null if the API names none. */
  reason: string | null;
  /** The other fields of the answer, such as `community` or `expires_at`. */
  details: Readonly<Record<string, unknown>>;
}

/** Why a request failed, told apart by `kind`. */
export type ApiFailure =
  | { kind: 'network' }
  | { kind: 'unauthenticated' }
  | { kind: 'restricted'; restriction: AccountRestriction }
  | { kind: 'email-unverified' }
  | ({ kind: 'forbidden' } & Refusal)
  /** `messages` are written for developers: use them to find the field, do not show them. */
  | { kind: 'validation'; messages: readonly string[] }
  | { kind: 'not-found' }
  /** 413: the answer would be too large, such as a thread of more than 500 comments. */
  | { kind: 'too-large' }
  /** 415: an uploaded file is not an accepted media type. */
  | { kind: 'unsupported-media-type' }
  | ({ kind: 'conflict' } & Refusal)
  /** `retryAfterSeconds` is null if the API did not say. */
  | { kind: 'rate-limited'; retryAfterSeconds: number | null }
  | { kind: 'server' }
  | { kind: 'unexpected' };

/** What every failed API call throws (apiErrorInterceptor). */
export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly failure: ApiFailure,
    /** 0 if there was no answer. */
    readonly status: number,
    options?: ErrorOptions,
  ) {
    // No server text: this message ends up in logs.
    super(`API request failed: ${failure.kind} (${status})`, options);
  }
}

/** The failure behind any caught error; `unexpected` if it is not from the API. */
export function failureOf(error: unknown): ApiFailure {
  return error instanceof ApiError ? error.failure : { kind: 'unexpected' };
}

export function toApiError(response: HttpErrorResponse): ApiError {
  return new ApiError(toFailure(response), response.status, { cause: response });
}

function toFailure(response: HttpErrorResponse): ApiFailure {
  const { status } = response;
  if (status >= 500) {
    return { kind: 'server' };
  }

  const body = readBody(response.error);
  switch (status) {
    case 0:
      return { kind: 'network' };
    case 400:
      return { kind: 'validation', messages: readMessages(body['message']) };
    case 401:
      return { kind: 'unauthenticated' };
    case 403:
      return toForbidden(body);
    case 404:
    case 410:
      return { kind: 'not-found' };
    case 409:
      return { kind: 'conflict', ...readRefusal(body) };
    case 413:
      return { kind: 'too-large' };
    case 415:
      return { kind: 'unsupported-media-type' };
    case 429:
      return {
        kind: 'rate-limited',
        retryAfterSeconds: readRetryAfter(response.headers.get('Retry-After')),
      };
    default:
      return { kind: 'unexpected' };
  }
}

function toForbidden(body: Record<string, unknown>): ApiFailure {
  const type = body['type'];
  if (type === 'suspension' || type === 'ban') {
    const expiresAt = body['expires_at'];
    return {
      kind: 'restricted',
      restriction: {
        type,
        expiresAt: typeof expiresAt === 'string' ? expiresAt : null,
        id: null,
      },
    };
  }
  if (body['reason'] === 'email_unverified') {
    return { kind: 'email-unverified' };
  }
  return { kind: 'forbidden', ...readRefusal(body) };
}

// Angular parses the body only of requests that expect JSON. The generated
// client requests routes without a response body as text, so their errors
// arrive as a JSON string. A proxy may also answer with HTML.
function readBody(body: unknown): Record<string, unknown> {
  let value = body;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function readRefusal(body: Record<string, unknown>): Refusal {
  const { reason, ...details } = body;
  return { reason: typeof reason === 'string' ? reason : null, details };
}

function readMessages(message: unknown): string[] {
  const messages: unknown[] = Array.isArray(message) ? message : [message];
  return messages.filter((entry) => typeof entry === 'string');
}

// The API sends seconds; a proxy in front of it may send a date.
function readRetryAfter(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const seconds = /^\d+$/.test(value)
    ? Number(value)
    : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isFinite(seconds) ? Math.max(1, seconds) : null;
}
