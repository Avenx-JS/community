import { InjectionToken } from '@angular/core';

// Where the community API runs. Set per deployment with
// <meta name="community-api-url" content="https://..."> in index.html;
// development defaults to the API's own port.
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () =>
    document
      .querySelector<HTMLMetaElement>('meta[name="community-api-url"]')
      ?.content.replace(/\/+$/, '') || 'http://localhost:3000',
});

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface AuthTokens {
  accessToken: string;
  user: { id: string; username: string };
  restriction?: unknown;
}

export interface AppAuthorization {
  code: string;
  redirect_uri: string;
}

// The API's error bodies carry message as a string or, from validation, a
// list of strings.
async function failure(response: Response): Promise<ApiError> {
  let message = `Request failed (${response.status}).`;
  try {
    const body = (await response.json()) as { message?: string | string[] };
    if (Array.isArray(body.message)) {
      message = body.message.join(' ');
    } else if (body.message) {
      message = body.message;
    }
  } catch {
    // Not JSON: keep the generic message.
  }
  if (response.status === 429) {
    message = 'Too many attempts. Wait a moment and try again.';
  }
  return new ApiError(response.status, message);
}

export async function postJson<T>(
  baseUrl: string,
  path: string,
  body: unknown,
  accessToken?: string,
): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw await failure(response);
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}
