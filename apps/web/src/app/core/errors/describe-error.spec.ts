import { ApiError, ApiFailure } from './api-error';
import { describeError } from './describe-error';

describe('describeError', () => {
  const describeFailure = (failure: ApiFailure) => describeError(new ApiError(failure, 0));

  it.each([
    [1, '1 second'],
    [59, '59 seconds'],
    [60, '1 minute'],
    [61, '2 minutes'],
    [3600, '60 minutes'],
    [3601, '2 hours'],
    [86_400, '24 hours'],
  ])('tells how long to wait after a 429 (%i s)', (retryAfterSeconds, wait) => {
    expect(describeFailure({ kind: 'rate-limited', retryAfterSeconds })).toEqual({
      message: `Too many requests. Try again in ${wait}.`,
      canRetry: true,
    });
  });

  it('copes with a 429 without a time', () => {
    expect(describeFailure({ kind: 'rate-limited', retryAfterSeconds: null }).message).toBe(
      'Too many requests. Try again later.',
    );
  });

  it('never shows server output', () => {
    const described = [
      describeFailure({ kind: 'validation', messages: ['SECRET'] }),
      describeFailure({ kind: 'conflict', reason: 'SECRET', details: { message: 'SECRET' } }),
      describeFailure({ kind: 'forbidden', reason: 'SECRET', details: { message: 'SECRET' } }),
      describeError(new Error('SECRET')),
      describeError('SECRET'),
    ];
    expect(JSON.stringify(described)).not.toContain('SECRET');
  });

  it.each([
    ['community_banned', 'You are banned from this community.'],
    ['user_blocked', 'This is not possible because one of you has blocked the other.'],
    ['something_new', 'You are not allowed to do this.'],
  ])('explains the refusal %s', (reason, message) => {
    expect(describeFailure({ kind: 'forbidden', reason, details: {} }).message).toBe(message);
  });

  it('offers a retry only where it can help', () => {
    expect(describeFailure({ kind: 'network' }).canRetry).toBe(true);
    expect(describeFailure({ kind: 'server' }).canRetry).toBe(true);
    expect(describeFailure({ kind: 'not-found' }).canRetry).toBe(false);
    expect(describeFailure({ kind: 'forbidden', reason: null, details: {} }).canRetry).toBe(false);
  });

  it('explains unsupported media types cleanly', () => {
    expect(describeFailure({ kind: 'unsupported-media-type' })).toEqual({
      message: 'This file type is not supported.',
      canRetry: false,
    });
  });
});
