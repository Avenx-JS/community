import { HttpHeaders } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Api } from '../api/generated/api';
import { postsFindAll } from '../api/generated/fn/posts/posts-find-all';
import { savedPostsSave } from '../api/generated/fn/saved-posts/saved-posts-save';
import { provideApi } from '../api/provide-api';
import { AccountNotices } from './account-notices';
import { ApiError, ApiFailure } from './api-error';

describe('API errors', () => {
  function setUp() {
    TestBed.configureTestingModule({ providers: [provideApi(), provideHttpClientTesting()] });
    return {
      api: TestBed.inject(Api),
      http: TestBed.inject(HttpTestingController),
      notices: TestBed.inject(AccountNotices),
    };
  }

  async function fail(
    status: number,
    body: object | string | null,
    headers: Record<string, string> = {},
  ): Promise<ApiError> {
    const { api, http } = setUp();
    const result = api.invoke(postsFindAll).catch((error: unknown) => error);
    http
      .expectOne('/api/posts')
      .flush(body, { status, statusText: 'Error', headers: new HttpHeaders(headers) });
    const error = await result;
    expect(error).toBeInstanceOf(ApiError);
    // Nothing is repeated, whatever the failure.
    http.verify();
    return error as ApiError;
  }

  const standard = (statusCode: number, message: string | string[]) => ({
    statusCode,
    message,
    error: 'Error',
  });

  it.each<[string, number, object | string | null, ApiFailure]>([
    ['token', 401, standard(401, 'Invalid or expired token'), { kind: 'unauthenticated' }],
    [
      'suspension',
      403,
      { type: 'suspension', expires_at: '2027-01-01T00:00:00.000Z' },
      {
        kind: 'restricted',
        restriction: { type: 'suspension', expiresAt: '2027-01-01T00:00:00.000Z', id: null },
      },
    ],
    [
      'ban',
      403,
      { type: 'ban' },
      { kind: 'restricted', restriction: { type: 'ban', expiresAt: null, id: null } },
    ],
    [
      'unverified email',
      403,
      { reason: 'email_unverified', message: 'Confirm your email address first' },
      { kind: 'email-unverified' },
    ],
    // One community, not the account.
    [
      'community ban',
      403,
      { reason: 'community_banned', community: 'angular' },
      { kind: 'forbidden', reason: 'community_banned', details: { community: 'angular' } },
    ],
    [
      'other 403',
      403,
      standard(403, 'Administrator access required'),
      {
        kind: 'forbidden',
        reason: null,
        details: standard(403, 'Administrator access required'),
      },
    ],
    [
      'validation list',
      400,
      standard(400, ['title must be a string', 'title is too long']),
      { kind: 'validation', messages: ['title must be a string', 'title is too long'] },
    ],
    [
      'validation text',
      400,
      standard(400, 'Invalid post ID'),
      { kind: 'validation', messages: ['Invalid post ID'] },
    ],
    ['not found', 404, standard(404, 'Post not found'), { kind: 'not-found' }],
    ['too large', 413, standard(413, 'Comment threads are limited'), { kind: 'too-large' }],
    ['gone', 410, standard(410, 'No longer available'), { kind: 'not-found' }],
    [
      'conflict',
      409,
      { reason: 'community_moderation', community_name: 'angular' },
      {
        kind: 'conflict',
        reason: 'community_moderation',
        details: { community_name: 'angular' },
      },
    ],
    ['server error', 500, standard(500, 'Internal server error'), { kind: 'server' }],
    ['HTML from a proxy', 502, '<html>Bad Gateway</html>', { kind: 'server' }],
    ['empty 403', 403, null, { kind: 'forbidden', reason: null, details: {} }],
    ['HTML 403', 403, '<html></html>', { kind: 'forbidden', reason: null, details: {} }],
    [
      'unsupported media type',
      415,
      standard(415, 'Unsupported'),
      { kind: 'unsupported-media-type' },
    ],
    ['other status', 418, standard(418, 'Teapot'), { kind: 'unexpected' }],
  ])('maps %s (%i)', async (_name, status, body, failure) => {
    const error = await fail(status, body);
    expect(error.failure).toEqual(failure);
    expect(error.status).toBe(status);
  });

  it('maps an unreachable server', async () => {
    const { api, http } = setUp();
    const result = api.invoke(postsFindAll).catch((error: unknown) => error);
    http.expectOne('/api/posts').error(new ProgressEvent('error'));
    expect(((await result) as ApiError).failure).toEqual({ kind: 'network' });
  });

  describe('429', () => {
    const limited = async (headers: Record<string, string>) => {
      const { failure } = await fail(429, standard(429, 'Too many requests'), headers);
      return failure;
    };

    it.each([
      ['90', 90],
      ['0', 1],
      ['soon', null],
    ])('reads Retry-After %s', async (header, retryAfterSeconds) => {
      expect(await limited({ 'Retry-After': header })).toEqual({
        kind: 'rate-limited',
        retryAfterSeconds,
      });
    });

    it('reads a date', async () => {
      const date = new Date(Date.now() + 60_000).toUTCString();
      const failure = await limited({ 'Retry-After': date });
      expect(failure.kind === 'rate-limited' && failure.retryAfterSeconds).toBeGreaterThan(50);
    });

    it('copes without the header', async () => {
      expect(await limited({})).toEqual({ kind: 'rate-limited', retryAfterSeconds: null });
    });
  });

  // Such routes are requested as text, so Angular leaves the error unparsed.
  it('recognises a restriction on a route without a response body', async () => {
    const { api, http, notices } = setUp();
    const result = api.invoke(savedPostsSave, { id: 'p-1' }).catch((error: unknown) => error);
    const call = http.expectOne('/api/posts/p-1/save');
    expect(call.request.responseType).toBe('text');
    call.flush('{"type":"ban"}', { status: 403, statusText: 'Forbidden' });
    expect(((await result) as ApiError).failure.kind).toBe('restricted');
    expect(notices.restriction()?.type).toBe('ban');
  });

  it('reports only restrictions and unconfirmed addresses globally', async () => {
    await fail(403, { reason: 'community_banned', community: 'angular' });
    const notices = TestBed.inject(AccountNotices);
    expect(notices.restriction()).toBeNull();
    expect(notices.emailUnverified()).toBe(false);
  });

  it('keeps server text out of the error message', async () => {
    const error = await fail(500, standard(500, 'SELECT * FROM users'));
    expect(error.message).toBe('API request failed: server (500)');
  });
});

describe('AccountNotices', () => {
  it('keeps the ID of a restriction when a later 403 comes without it', () => {
    const notices = TestBed.inject(AccountNotices);
    notices.setRestriction({ type: 'ban', expiresAt: null, id: 'r-1' });
    notices.report({
      kind: 'restricted',
      restriction: { type: 'ban', expiresAt: null, id: null },
    });
    expect(notices.restriction()?.id).toBe('r-1');
    notices.clear();
    expect(notices.restriction()).toBeNull();
  });
});
