import { safeReturnUrl } from './return-url';

describe('safeReturnUrl', () => {
  it.each(['/', '/posts/1', '/posts?sort=top&time=week#comments', '/search?q=//example.com'])(
    'keeps %s',
    (url) => expect(safeReturnUrl(url)).toBe(url),
  );

  it.each([
    'https://example.com',
    '//example.com',
    '///example.com',
    '/\\example.com',
    '\\\\example.com',
    '/\t/example.com',
    '/\n/example.com',
    ' //example.com',
    '/.//example.com',
    '/..//example.com',
    'javascript:alert(1)',
    'example.com',
    '',
    null,
    undefined,
    ['/posts'],
  ])('replaces %j', (url) => expect(safeReturnUrl(url)).toBe('/'));
});
