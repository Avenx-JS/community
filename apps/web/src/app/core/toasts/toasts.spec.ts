import { TestBed } from '@angular/core/testing';
import { Toasts } from './toasts';

describe('Toasts', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const messages = (toasts: Toasts) => toasts.toasts().map(({ message }) => message);

  it('removes each toast after a while, or when dismissed', () => {
    const toasts = TestBed.inject(Toasts);
    toasts.show('One');
    vi.advanceTimersByTime(5_000);
    toasts.show('Two');
    vi.advanceTimersByTime(3_000);
    expect(messages(toasts)).toEqual(['Two']);
    toasts.dismiss(toasts.toasts()[0].id);
    expect(messages(toasts)).toEqual([]);
  });

  it('keeps toasts while held, and gives them the full time again', () => {
    const toasts = TestBed.inject(Toasts);
    toasts.show('One');
    toasts.hold();
    toasts.show('Two');
    vi.advanceTimersByTime(60_000);
    expect(messages(toasts)).toEqual(['One', 'Two']);
    toasts.release();
    vi.advanceTimersByTime(7_999);
    expect(messages(toasts)).toEqual(['One', 'Two']);
    vi.advanceTimersByTime(1);
    expect(messages(toasts)).toEqual([]);
  });

  it('does not hold the next toast after the last one was dismissed', () => {
    const toasts = TestBed.inject(Toasts);
    toasts.show('One');
    toasts.hold();
    toasts.dismiss(toasts.toasts()[0].id);
    toasts.show('Two');
    vi.advanceTimersByTime(8_000);
    expect(messages(toasts)).toEqual([]);
  });
});
