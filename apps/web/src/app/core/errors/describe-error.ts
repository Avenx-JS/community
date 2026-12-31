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
      return FORBIDDEN_REASONS[failure.reason ?? ''] ?? 'You are not allowed to do this.';
    case 'validation':
      return 'Some of the information is not valid. Check it and try again.';
    case 'not-found':
      return 'This does not exist or is no longer available.';
    case 'too-large':
      return 'This is too large to show at once.';
    case 'unsupported-media-type':
      return 'This file type is not supported.';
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

// The causes of a 403 that the API names, and that a user can understand.
const FORBIDDEN_REASONS: Readonly<Record<string, string>> = {
  community_banned: 'You are banned from this community.',
  // After RulesConsent (core/rules) has asked, and the user has not accepted.
  community_rules_not_accepted: 'You have to accept the rules of this community first.',
  // The API does not say who blocked whom, and neither do we.
  user_blocked: 'This is not possible because one of you has blocked the other.',
  join_request_required: 'You have to ask to join this community. Reload the page to do so.',
  private_community: 'Only members of this community can see this.',
};

// Rounds up, so that trying again after the stated time works.
function formatWait(seconds: number): string {
  const [size, unit] =
    seconds < 60 ? [1, 'second'] : seconds <= 60 * 60 ? [60, 'minute'] : [60 * 60, 'hour'];
  return new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'long' }).format(
    Math.ceil(seconds / size),
  );
}
