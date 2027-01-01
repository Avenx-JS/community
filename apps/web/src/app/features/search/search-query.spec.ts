import { ApiError, ApiFailure } from '../../core/errors/api-error';
import {
  hasSearchableWord,
  isContentSearchType,
  isValidCalendarDate,
  mapSearchApiError,
  parseSearchPage,
  toUtcNextDayStartIso,
  toUtcStartIso,
  validateSearchQuery,
} from './search-query';

const apiError = (failure: ApiFailure, status: number) => new ApiError(failure, status);

describe('search-query', () => {
  it('detects searchable full-text words of at least 3 letters or digits', () => {
    expect(hasSearchableWord('go C++')).toBe(false);
    expect(hasSearchableWord('+++ ---')).toBe(false);
    expect(hasSearchableWord('to api')).toBe(true);
    expect(hasSearchableWord('café')).toBe(true);
  });

  it('caps parsed page numbers to the API search limit (1..100)', () => {
    expect(parseSearchPage(undefined)).toBe(1);
    expect(parseSearchPage('0')).toBe(1);
    expect(parseSearchPage('101')).toBe(1);
    expect(parseSearchPage('2.5')).toBe(1);
    expect(parseSearchPage('100')).toBe(100);
  });

  it('validates calendar dates and converts inclusive end dates to exclusive UTC bounds', () => {
    expect(isValidCalendarDate('2026-12-31')).toBe(true);
    expect(isValidCalendarDate('2026-02-30')).toBe(false);
    expect(isValidCalendarDate('not-a-date')).toBe(false);
    expect(toUtcStartIso('2026-12-31')).toBe('2026-12-31T00:00:00.000Z');
    expect(toUtcNextDayStartIso('2026-12-31')).toBe('2027-01-01T00:00:00.000Z');
  });

  it('applies content filter rules only to posts and comments', () => {
    expect(isContentSearchType('posts')).toBe(true);
    expect(isContentSearchType('comments')).toBe(true);
    expect(isContentSearchType('users')).toBe(false);
    expect(isContentSearchType('communities')).toBe(false);

    expect(
      validateSearchQuery({
        q: 'ab',
        type: 'posts',
        community: '',
        author: '',
        from: '',
        to: '',
      }).q,
    ).toContain('3 to 100');

    expect(
      validateSearchQuery({
        q: '++',
        type: 'users',
        community: 'invalid name',
        author: 'a',
        from: '2026-12-10',
        to: '2026-12-01',
      }).q,
    ).toContain('3 to 100');

    // Users allow any 3 characters and ignore content-only filters.
    expect(
      validateSearchQuery({
        q: 'a_b',
        type: 'users',
        community: 'invalid name',
        author: 'a',
        from: '2026-12-10',
        to: '2026-12-01',
      }),
    ).toEqual({});

    expect(
      validateSearchQuery({
        q: 'go ++',
        type: 'posts',
        community: 'bad name',
        author: 'ab',
        from: '2026-12-10',
        to: '2026-12-01',
      }),
    ).toEqual({
      q: 'Include at least one word of 3 or more letters or digits.',
      community: 'Use 1 to 50 letters, digits, underscores, or hyphens.',
      author: 'Use 3 to 50 letters, digits, or underscores.',
      dates: 'The end date must be on or after the start date.',
    });

    // Same-day from/to is valid because `to` becomes next day start UTC.
    expect(
      validateSearchQuery({
        q: 'tomato',
        type: 'comments',
        community: 'gardening',
        author: 'kim',
        from: '2026-12-10',
        to: '2026-12-10',
      }),
    ).toEqual({});
  });

  it('explains 404 filter errors clearly', () => {
    expect(
      mapSearchApiError(apiError({ kind: 'not-found' }, 404), {
        community: 'missing',
        author: '',
      }).message,
    ).toContain('community');
    expect(
      mapSearchApiError(apiError({ kind: 'not-found' }, 404), {
        community: '',
        author: 'nobody',
      }).message,
    ).toContain('author');
    expect(
      mapSearchApiError(apiError({ kind: 'not-found' }, 404), {
        community: 'missing',
        author: 'nobody',
      }).message,
    ).toContain('community or author');
  });
});
