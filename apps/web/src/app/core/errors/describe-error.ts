import { ErrorDescription } from '../../shared/states/error-state';
import { ApiFailure, failureOf } from './api-error';

/**
 * The text for a user, and whether trying again can help. Never contains
 * server output. A feature overrides the cases it knows more about, such as a
 * conflict or a validation error at a form field.
 */
export function describeError(error: unknown): ErrorDescription {
  const failure = failureOf(error);
  return { message: messageFor(failure), canRetry: RETRYABLE.has(failure.kind) };
}

const RETRYABLE: ReadonlySet<ApiFailure['kind']> = new Set([
  'network',
  'rate-limited',
  'server',
  'unexpected',
]);

function messageFor(failure: ApiFailure): string {
  switch (failure.kind) {
    case 'network':
      return 'The server cannot be reached. Check your connection and try again.';
    case 'unauthenticated':
      return 'Sign in to continue.';
    case 'restricted':
      return failure.restriction.type === 'ban'
        ? 'Your account is banned, so this is not available.'
        : 'Your account is suspended, so this is not available.';
    case 'email-unverified':
      return 'Confirm your email address first.';
    case 'forbidden':
      return 'You are not allowed to do this.';
    case 'validation':
      return 'Some of the information is not valid. Check it and try again.';
    case 'not-found':
      return 'This does not exist or is no longer available.';
    case 'conflict':
      return 'This is not possible in the current state. Reload the page to see what changed.';
    case 'rate-limited':
      return failure.retryAfterSeconds === null
        ? 'Too many requests. Try again later.'
        : `Too many requests. Try again in ${formatWait(failure.retryAfterSeconds)}.`;
    case 'server':
    case 'unexpected':
      return 'Something went wrong. Try again later.';
  }
}

// Rounds up, so that trying again after the stated time works.
function formatWait(seconds: number): string {
  const [size, unit] =
    seconds < 60 ? [1, 'second'] : seconds <= 60 * 60 ? [60, 'minute'] : [60 * 60, 'hour'];
  return new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'long' }).format(
    Math.ceil(seconds / size),
  );
}
