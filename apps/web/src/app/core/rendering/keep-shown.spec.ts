import { Resource, signal } from '@angular/core';
import { keepShown } from './keep-shown';

describe('keepShown', () => {
  const value = signal<string | undefined>(undefined);
  const error = signal<Error | undefined>(undefined);
  const key = signal('');
  const user = signal<string | null>(null);

  function setUp() {
    value.set('for guests');
    error.set(undefined);
    key.set('a');
    user.set(null);
    const resource = { value, error, hasValue: () => value() !== undefined };
    const shown = keepShown(resource as unknown as Resource<string | undefined>, key, user);
    expect(shown()).toBe('for guests');
    return shown;
  }

  it("keeps the guest's view until there is one for the user", () => {
    const shown = setUp();
    user.set('u-1');
    value.set(undefined);
    expect(shown()).toBe('for guests');
    value.set('for u-1');
    expect(shown()).toBe('for u-1');
  });

  it('drops what belongs to another key', () => {
    const shown = setUp();
    key.set('b');
    value.set(undefined);
    expect(shown()).toBeNull();
  });

  it('drops what a user saw when somebody else, or nobody, is signed in', () => {
    for (const next of ['u-2', null]) {
      const shown = setUp();
      user.set('u-1');
      value.set('for u-1');
      expect(shown()).toBe('for u-1');
      user.set(next);
      value.set(undefined);
      expect(shown()).toBeNull();
    }
  });

  it('shows nothing after a failure', () => {
    const shown = setUp();
    value.set(undefined);
    error.set(new Error('failed'));
    expect(shown()).toBeNull();
  });
});
