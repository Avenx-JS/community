// Playwright's global setup: runs once the API is up, and creates through it
// what a reader finds, so that the data has the shape the API gives it.
import { API_URL, connect, DATABASE } from './environment.ts';
import {
  AUTHOR,
  COMMENT_TEXT,
  COMMUNITY,
  NEWCOMER,
  POST_TEXT,
  POST_TITLE,
  PASSWORD,
  READER,
  RULE,
} from './data.ts';

async function call<T>(path: string, body: object, token?: string, method = 'POST'): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

async function register(account: { username: string; email: string }): Promise<string> {
  const { accessToken } = await call<{ accessToken: string }>('/auth/register', {
    ...account,
    password: PASSWORD,
  });
  return accessToken;
}

export default async function seed(): Promise<void> {
  const author = await register(AUTHOR);
  const reader = await register(READER);
  await register(NEWCOMER);

  // Publishing needs a confirmed address; the code would come by email.
  const connection = await connect({ database: DATABASE });
  try {
    await connection.execute(
      'UPDATE users SET email_verified_at = NOW() WHERE username IN (?, ?)',
      [AUTHOR.username, READER.username],
    );
  } finally {
    await connection.end();
  }

  const community = await call<{ id: string }>(
    '/communities',
    { name: COMMUNITY, description: 'Vegetables, mostly.' },
    author,
  );
  const post = await call<{ id: string }>(
    '/posts',
    { title: POST_TITLE, type: 'text', content: POST_TEXT, community_id: community.id },
    author,
  );
  await call(`/posts/${post.id}/comments`, { content: COMMENT_TEXT }, author);
  await call(`/communities/${COMMUNITY}/subscribe`, {}, reader);
  await call(`/communities/${COMMUNITY}/rules`, { items: [{ title: RULE }] }, author, 'PUT');
}
