import { linkedSignal, Resource, Signal } from '@angular/core';

/**
 * The value of a resource whose answer depends on the viewer, or null. When a
 * guest turns out to be signed in, the guest's answer stays until the new one is
 * there, so that a page from the server does not collapse. Nothing stays for
 * another `key`, which says what is shown, or after someone has signed out.
 */
export function keepShown<T>(
  resource: Resource<T | undefined>,
  key: () => string,
  user: () => string | null,
): Signal<T | null> {
  return linkedSignal<Shown<T>, T | null>({
    source: () => ({
      value: resource.hasValue() ? resource.value() : null,
      failed: resource.error() !== undefined,
      key: key(),
      user: user(),
    }),
    computation: ({ value, failed, key, user }, previous) => {
      if (value !== null || failed || !previous || previous.source.key !== key) {
        return value;
      }
      const before = previous.source.user;
      return before === user || before === null ? previous.value : null;
    },
  });
}

interface Shown<T> {
  value: T | null;
  failed: boolean;
  key: string;
  user: string | null;
}
