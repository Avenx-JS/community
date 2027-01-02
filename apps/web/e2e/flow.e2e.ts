import { expect, type Page, test } from '@playwright/test';
import {
  AUTHOR,
  COMMENT_TEXT,
  COMMUNITY,
  NEW_COMMUNITY,
  NEWCOMER,
  PASSWORD,
  POST_TEXT,
  POST_TITLE,
  READER,
  RULE,
} from './support/data.ts';

// From reading as a guest to a published comment, against the real API.
// The tests build on each other: one database, in this order.
test.describe.configure({ mode: 'serial' });

const MY_COMMENT = 'Mine are still green. Written by the end-to-end test.';
const MY_REPLY = 'A reply, from the end-to-end test.';

async function signIn(page: Page, { username } = READER): Promise<void> {
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await main.getByLabel('Username or email address').fill(username);
  await main.getByLabel('Password').fill(PASSWORD);
  await main.getByRole('button', { name: 'Sign in' }).click();
}

function comment(page: Page, text: string) {
  return page.locator('article', { hasText: text });
}

test('a guest reads the public posts and a post with its comments', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Posts' })).toBeVisible();
  await page.getByRole('link', { name: POST_TITLE }).click();

  await expect(page).toHaveURL(/\/posts\/[\w-]+$/);
  await expect(page.getByRole('heading', { level: 1, name: POST_TITLE })).toBeVisible();
  await expect(page).toHaveTitle(`${POST_TITLE} | Avenx.js Community`);
  await expect(page.getByText(POST_TEXT)).toBeVisible();
  await expect(comment(page, COMMENT_TEXT)).toContainText(AUTHOR.username);
});

test('a guest who votes signs in first, and comes back to the post', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: POST_TITLE }).click();
  await expect(page.getByRole('heading', { level: 1, name: POST_TITLE })).toBeVisible();
  const postUrl = page.url();

  await page
    .getByRole('group', { name: 'Vote on the post' })
    .getByRole('button', { name: 'Upvote' })
    .click();
  await expect(page).toHaveURL(/\/auth\/login\?returnUrl=/);
  await signIn(page);
  await expect(page).toHaveURL(postUrl);
});

test('a signed-in reader accepts the rules, votes, comments and replies, and it all stays', async ({
  page,
}) => {
  await page.goto('/auth/login');
  await signIn(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Your feed' })).toBeVisible();
  await page.getByRole('link', { name: POST_TITLE }).click();
  await expect(page.getByRole('heading', { level: 1, name: POST_TITLE })).toBeVisible();

  const upvote = page
    .getByRole('group', { name: 'Vote on the post' })
    .getByRole('button', { name: 'Upvote' });
  await upvote.click();
  const rules = page.getByRole('dialog', { name: /^Rules of/ });
  await expect(rules.getByRole('heading', { name: RULE })).toBeVisible();
  await rules.getByRole('button', { name: 'Accept the rules' }).click();
  await expect(rules).toBeHidden();
  // The vote goes out without another click.
  await expect(upvote).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel('Your comment').fill(MY_COMMENT);
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Your comment is published.')).toBeVisible();
  await expect(comment(page, MY_COMMENT)).toContainText(READER.username);

  await comment(page, COMMENT_TEXT).getByRole('button', { name: 'Reply' }).click();
  const replyField = page.getByLabel(`Reply to ${AUTHOR.username}`);
  await expect(replyField).toBeFocused();
  await replyField.fill(MY_REPLY);
  await comment(page, COMMENT_TEXT).getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Your reply is published.')).toBeVisible();

  // The same view after a reload, from what the API stored.
  await page.reload();
  await expect(upvote).toHaveAttribute('aria-pressed', 'true');
  await expect(comment(page, MY_COMMENT)).toBeVisible();
  // The reply is nested below the comment it answers.
  await expect(
    page.locator('li', { has: comment(page, COMMENT_TEXT) }).locator('li', { hasText: MY_REPLY }),
  ).toBeVisible();
});

test('the address keeps the feed controls', async ({ page }) => {
  await page.goto('/auth/login');
  await signIn(page);
  await page.getByRole('link', { name: 'Both', exact: true }).click();
  await expect(page).toHaveURL(/source=all/);
  await page.getByRole('link', { name: 'Top', exact: true }).click();
  await expect(page).toHaveURL(/sort=top/);

  await page.reload();
  await expect(page.getByRole('link', { name: 'Both', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page.getByRole('link', { name: 'Top', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page.getByRole('link', { name: POST_TITLE })).toBeVisible();

  await page.goBack();
  await expect(page).not.toHaveURL(/sort=top/);
});

test('a newcomer starts on the public posts', async ({ page }) => {
  await page.goto('/auth/login');
  await signIn(page, NEWCOMER);
  await expect(page).toHaveURL(/source=public/);
  await expect(page.getByRole('link', { name: POST_TITLE })).toBeVisible();

  await page.getByRole('link', { name: 'Subscriptions', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Show all public posts' })).toBeVisible();
});

test('an empty feed leads to the public posts', async ({ page }) => {
  await page.goto('/auth/login');
  await signIn(page);
  // The reader follows nobody.
  await page.getByRole('link', { name: 'Following', exact: true }).click();
  await page.getByRole('link', { name: 'Show all public posts' }).click();
  await expect(page).toHaveURL(/source=public/);
  await expect(page.getByRole('link', { name: POST_TITLE })).toBeVisible();
});

test('a newcomer finds a community, joins it and has its posts in the feed', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Communities', exact: true }).click();
  await page.getByRole('main').getByRole('searchbox').fill(COMMUNITY);
  await page.getByRole('main').getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/search=/);
  await page.getByRole('main').getByRole('link', { name: COMMUNITY }).click();
  await expect(page.getByRole('heading', { level: 1, name: COMMUNITY })).toBeVisible();
  await expect(page.getByRole('link', { name: POST_TITLE })).toBeVisible();

  await page.getByRole('link', { name: 'Sign in to join' }).click();
  await signIn(page, NEWCOMER);
  await expect(page).toHaveURL(new RegExp(`/communities/${COMMUNITY}$`));
  await page.getByRole('button', { name: 'Join' }).click();
  await page
    .getByRole('dialog', { name: /^Rules of/ })
    .getByRole('button', { name: 'Accept the rules' })
    .click();
  await expect(page.getByText('You are a member.')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Leave' })).toBeVisible();
  await page.goto('/?source=subscriptions');
  await expect(page.getByRole('heading', { level: 1, name: 'Your feed' })).toBeVisible();
  await expect(page.getByRole('link', { name: POST_TITLE })).toBeVisible();
});

test('a reader creates a community', async ({ page }) => {
  await page.goto('/communities');
  await page.getByRole('link', { name: 'Create a community' }).click();
  await signIn(page);
  await page.getByLabel('Name', { exact: true }).fill(NEW_COMMUNITY);
  await expect(page.getByText(`${NEW_COMMUNITY} is available.`)).toBeVisible();
  await page.getByLabel('Description (optional)').fill('Plants without a garden.');
  await page.getByRole('button', { name: 'Create community' }).click();

  await expect(page).toHaveURL(`/communities/${NEW_COMMUNITY}`);
  await expect(page.getByRole('heading', { level: 1, name: NEW_COMMUNITY })).toBeVisible();
  await expect(page.getByText('Plants without a garden.')).toBeVisible();
  await expect(page.getByText('You created this community.')).toBeVisible();
});
