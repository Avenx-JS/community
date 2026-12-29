/** What the seed creates and the tests look for. The database is fresh on every run. */

export const PASSWORD = 'e2e password that is long enough';

/** Wrote the post and its first comment. */
export const AUTHOR = { username: 'e2e_author', email: 'e2e_author@example.com' };
/** Subscribed to the community; signs in during the tests. */
export const READER = { username: 'e2e_reader', email: 'e2e_reader@example.com' };
/** Subscribed to nothing. */
export const NEWCOMER = { username: 'e2e_newcomer', email: 'e2e_newcomer@example.com' };

/** Created during the tests. */
export const NEW_COMMUNITY = 'e2e_balcony';

export const COMMUNITY = 'e2e_garden';
/** Published after READER joined, so that they have not accepted it. */
export const RULE = 'Only talk about plants';
export const POST_TITLE = 'First tomatoes of the year';
export const POST_TEXT = 'Planted in April, picked today.';
export const COMMENT_TEXT = 'They look delicious.';
