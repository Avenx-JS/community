/** The query parameter with the page to open after signing in. */
export const RETURN_URL = 'returnUrl';

/**
 * A path inside this application, or `/`. The value comes from the address bar,
 * so a link from anyone may contain another site.
 */
export function safeReturnUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) {
    return '/';
  }
  try {
    // Parsed as the browser does, which reads `//host` and `/\host` as a host
    // and ignores tabs and line breaks.
    const base = 'http://internal.invalid';
    const url = new URL(value, base);
    const path = url.pathname + url.search + url.hash;
    return url.origin === base && !path.startsWith('//') ? path : '/';
  } catch {
    return '/';
  }
}
