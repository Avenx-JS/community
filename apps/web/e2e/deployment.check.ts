import { expect, type Page, test } from '@playwright/test';
import { execSync } from 'node:child_process';
import { COMMUNITY, PASSWORD, POST_TEXT, POST_TITLE, READER, RULE } from './support/data.ts';

// The rules of docs/architecture/web-rendering.md, against nginx, the renderer
// and the API together. In this order: the last test stops the renderer.
test.describe.configure({ mode: 'serial' });

const STOP_RENDERER = process.env['E2E_STOP_RENDERER'] ?? 'docker compose --profile proxy stop web';

/** Collects what the browser refuses or reports; a failed sign-in check is normal for guests. */
function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/api/auth/refresh')) {
      problems.push(message.text());
    }
  });
  return problems;
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the home page has its public posts', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    expect(response?.headers()['x-robots-tag']).toBeUndefined();
    expect(response?.headers()['cache-control']).toBe('private, no-cache');
    await expect(page.getByRole('heading', { level: 1, name: 'Posts' })).toBeVisible();
    await expect(page.getByRole('link', { name: POST_TITLE })).toBeVisible();
    await expect(page.getByText(POST_TEXT)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveCount(0);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /^http.*\/$/);
  });

  test('a community has its rules and posts, and can be found', async ({ page }) => {
    const response = await page.goto(`/communities/${COMMUNITY}`);
    expect(response?.status()).toBe(200);
    expect(response?.headers()['x-robots-tag']).toBeUndefined();
    await expect(page).toHaveTitle(`${COMMUNITY} | Avenx.js Community`);
    await expect(page.getByRole('heading', { name: RULE })).toBeVisible();
    await expect(page.getByRole('link', { name: POST_TITLE })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in to join' })).toBeVisible();
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      new RegExp(`/communities/${COMMUNITY}$`),
    );

    await page.goto('/communities');
    await page.getByRole('main').getByRole('searchbox').fill(COMMUNITY);
    await page.getByRole('main').getByRole('button', { name: 'Search' }).click();
    await expect(page).toHaveURL(`/communities?search=${COMMUNITY}`);
    await expect(page.getByRole('link', { name: COMMUNITY })).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex');
  });
});

test('the legal pages come from the server', async ({ request }) => {
  for (const [url, heading] of [
    ['/privacy', 'Privacy policy'],
    ['/terms', 'Terms of use'],
  ]) {
    const response = await request.get(url);
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain(`>${heading}</h1>`);
  }
});

test('an unknown community is not found', async ({ request }) => {
  const response = await request.get('/communities/does-not-exist');
  expect(response.status()).toBe(404);
  const text = await response.text();
  expect(text).toContain('Community not found');
  expect(text).toContain('content="noindex"');
});

test('a cookie, a token or a forged address does not change a page', async ({ request }) => {
  // Angular Material numbers this element per process, not per visitor.
  const withoutCounter = (page: string) => page.replace(/(id="cdk-live-announcer-)\d+"/, '$1"');
  const guest = withoutCounter(await (await request.get('/')).text());
  expect(guest).toContain(POST_TITLE);
  const other = await request.get('/', {
    headers: {
      cookie: 'community_refresh=secret',
      authorization: 'Bearer secret',
      'x-forwarded-for': '203.0.113.7',
      'x-forwarded-host': 'evil.example',
      'x-forwarded-port': '1',
      'x-forwarded-prefix': '/evil',
    },
  });
  expect(withoutCounter(await other.text())).toBe(guest);
});

for (const [path, status] of [
  ['/auth/login', 200],
  ['/posts/some-id', 200],
  ['/moderation', 200],
  ['/does-not-exist', 404],
  ['/auth/does-not-exist', 404],
] as const) {
  test(`${path} answers ${status} and is not indexed`, async ({ request }) => {
    const response = await request.get(path);
    expect(response.status()).toBe(status);
    expect(response.headers()['x-robots-tag']).toBe('noindex');
    expect(response.headers()['content-security-policy']).toContain("script-src 'self';");
  });
}

test('a missing file of the build is no page', async ({ request }) => {
  const response = await request.get('/main-ABCD2345.js');
  expect(response.status()).toBe(404);
  expect(response.headers()['content-security-policy']).toBeDefined();
});

test('the browser takes over the page of the server without loading it again', async ({ page }) => {
  const problems = watch(page);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  // Runs before the scripts of the page, and is not bound by its policy.
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      const card = document.querySelector('app-post-card');
      if (document.readyState === 'interactive' && card) {
        Object.assign(card, { fromServer: true });
      }
    });
  });
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  const upvote = page.getByRole('button', { name: 'Upvote' }).first();
  await expect(upvote).toBeEnabled();
  expect(
    await page
      .locator('app-post-card')
      .first()
      .evaluate((card) => 'fromServer' in card),
  ).toBe(true);
  await expect(page.getByRole('link', { name: POST_TITLE })).toHaveCount(1);
  expect(requests).not.toContain('/api/posts');
  // It works: a guest who votes is sent to sign in.
  await upvote.click();
  await expect(page).toHaveURL(/\/auth\/login/);
  expect(problems).toEqual([]);
});

test('for a signed-in user the feed replaces the public posts in place', async ({ page }) => {
  const problems = watch(page);
  await page.goto('/auth/login');
  const main = page.getByRole('main');
  await main.getByLabel('Username or email address').fill(READER.username);
  await main.getByLabel('Password').fill(PASSWORD);
  await main.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your feed' })).toBeVisible();

  // From here on, no moment without posts, although the feed takes a while.
  await page.route('**/api/feed?*', async (route) => {
    await new Promise((done) => setTimeout(done, 500));
    await route.continue();
  });
  await page.addInitScript(() => {
    const seen = { loading: false };
    Object.assign(globalThis, { seen });
    new MutationObserver(() => {
      seen.loading ||= !!document.querySelector('app-home app-loading-state');
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Your feed' })).toBeVisible();
  await expect(page.getByRole('link', { name: POST_TITLE })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('link', { name: POST_TITLE })).toHaveCount(1);
  expect(await page.evaluate(() => (globalThis as never as { seen: object }).seen)).toEqual({
    loading: false,
  });
  expect(problems).toEqual([]);
});

test('without the renderer, the browser renders the pages', async ({ page, request }) => {
  execSync(STOP_RENDERER, { stdio: 'inherit' });
  const response = await request.get('/');
  expect(response.status()).toBe(503);
  expect(response.headers()['retry-after']).toBe('30');
  expect(response.headers()['content-security-policy']).toBeDefined();

  await page.goto('/');
  await expect(page.getByRole('link', { name: POST_TITLE })).toBeVisible();
  await page.getByRole('link', { name: POST_TITLE }).click();
  await expect(page.getByRole('heading', { level: 1, name: POST_TITLE })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: POST_TITLE })).toBeVisible();
});
