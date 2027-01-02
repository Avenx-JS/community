import {
  CommentSearchResultListResponse,
  CommunitySearchResultListResponse,
  PostSearchResultListResponse,
  UserSearchResultListResponse,
} from '../../core/api/generated/models';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { ErrorDescription } from '../../shared/states/error-state';
import { Choice } from '../../shared/ui/choice-links';

export const SEARCH_TYPES = [
  { label: 'Posts', value: 'posts' },
  { label: 'Communities', value: 'communities' },
  { label: 'Users', value: 'users' },
  { label: 'Comments', value: 'comments' },
] as const satisfies readonly Choice[];

export const SEARCH_SORTS = [
  { label: 'Relevance', value: 'relevance' },
  { label: 'New', value: 'new' },
] as const satisfies readonly Choice[];

export type SearchType = (typeof SEARCH_TYPES)[number]['value'];
export type SearchSort = (typeof SEARCH_SORTS)[number]['value'];

export type SearchResultEnvelope =
  | UserSearchResultListResponse
  | CommunitySearchResultListResponse
  | PostSearchResultListResponse
  | CommentSearchResultListResponse;

export const SEARCH_MIN_LENGTH = 3;
export const SEARCH_MAX_LENGTH = 100;
export const SEARCH_MAX_PAGE = 100;
export const SEARCH_PAGE_SIZE = 20;
export const SEARCH_MAX_RESULTS = SEARCH_MAX_PAGE * SEARCH_PAGE_SIZE;

const FULL_TEXT_WORD = /[\p{L}\p{N}_]+/gu;
const COMMUNITY_NAME = /^[A-Za-z0-9_-]{1,50}$/;
const AUTHOR_USERNAME = /^[a-zA-Z0-9_]{3,50}$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface SearchFilterErrors {
  readonly q?: string;
  readonly community?: string;
  readonly author?: string;
  readonly dates?: string;
}

export interface SearchFilterState {
  readonly q: string;
  readonly type: SearchType;
  readonly community: string;
  readonly author: string;
  readonly from: string;
  readonly to: string;
}

export function isContentSearchType(type: SearchType): boolean {
  return type === 'posts' || type === 'comments';
}

export function parseSearchPage(value: string | undefined): number {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 && page <= SEARCH_MAX_PAGE ? page : 1;
}

export function hasSearchableWord(q: string): boolean {
  const words = q.match(FULL_TEXT_WORD) ?? [];
  return words.some((word) => [...word].length >= SEARCH_MIN_LENGTH);
}

export function isValidCalendarDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function toUtcStartIso(date: string): string {
  return `${date}T00:00:00.000Z`;
}

/** Converts an inclusive date input to an exclusive UTC upper bound for `[from, to)`. */
export function toUtcNextDayStartIso(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return next.toISOString();
}

export function validateSearchQuery(state: SearchFilterState): SearchFilterErrors {
  const errors: { -readonly [K in keyof SearchFilterErrors]: string } = {};
  const q = state.q.trim();

  if (q.length < SEARCH_MIN_LENGTH || q.length > SEARCH_MAX_LENGTH) {
    errors.q = `Enter ${SEARCH_MIN_LENGTH} to ${SEARCH_MAX_LENGTH} characters.`;
  } else if (state.type !== 'users' && !hasSearchableWord(q)) {
    errors.q = `Include at least one word of ${SEARCH_MIN_LENGTH} or more letters or digits.`;
  }

  if (isContentSearchType(state.type)) {
    const community = state.community.trim();
    if (community && !COMMUNITY_NAME.test(community)) {
      errors.community = 'Use 1 to 50 letters, digits, underscores, or hyphens.';
    }

    const author = state.author.trim();
    if (author && !AUTHOR_USERNAME.test(author)) {
      errors.author = 'Use 3 to 50 letters, digits, or underscores.';
    }

    const from = state.from.trim();
    const to = state.to.trim();
    if (from && !isValidCalendarDate(from)) {
      errors.dates = 'Enter a valid start date.';
    } else if (to && !isValidCalendarDate(to)) {
      errors.dates = 'Enter a valid end date.';
    } else if (from && to && toUtcStartIso(from) >= toUtcNextDayStartIso(to)) {
      errors.dates = 'The end date must be on or after the start date.';
    }
  }

  return errors;
}

export function mapSearchApiError(
  error: unknown,
  filters: { readonly community: string; readonly author: string },
): ErrorDescription {
  const failure = failureOf(error);
  if (failure.kind === 'not-found') {
    const hasCommunity = filters.community.trim().length > 0;
    const hasAuthor = filters.author.trim().length > 0;
    if (hasCommunity && !hasAuthor) {
      return {
        message: 'The specified community was not found or is not visible to you.',
        canRetry: false,
      };
    }
    if (hasAuthor && !hasCommunity) {
      return {
        message: 'The specified author was not found.',
        canRetry: false,
      };
    }
    return {
      message: 'The specified community or author filter was not found.',
      canRetry: false,
    };
  }
  return describeError(error);
}
