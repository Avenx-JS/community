import { RelativeTime } from './relative-time';

describe('RelativeTime', () => {
  const now = Date.parse('2026-03-20T12:00:00Z');
  beforeEach(() => vi.useFakeTimers({ now }));
  afterEach(() => vi.useRealTimers());

  it.each([
    ['2026-03-20T12:00:30Z', 'just now'],
    ['2026-03-20T11:59:30Z', 'just now'],
    ['2026-03-20T11:59:00Z', '1 minute ago'],
    ['2026-03-20T09:01:00Z', '2 hours ago'],
    ['2026-03-18T11:00:00Z', '2 days ago'],
    ['2026-03-06T12:00:00Z', '2 weeks ago'],
    ['2026-01-02T12:00:00Z', 'Jan 2, 2026'],
  ])('describes %s as %s', (value, text) => {
    expect(new RelativeTime().transform(value)).toBe(text);
  });
});
