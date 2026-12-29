import { Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { catchError, debounceTime, from, map, Observable, of, switchMap, tap } from 'rxjs';
import { NameAvailabilityResponse } from '../api/generated/models';

/**
 * Says whether the name in a field is free, while the user types; empty when
 * there is nothing to say. Names that do not match `rule` are not asked for.
 * Call it in the constructor or a field initializer of the page.
 */
export function nameAvailability(
  control: FormControl<string>,
  rule: RegExp,
  ask: (name: string) => Promise<NameAvailabilityResponse>,
): Signal<string> {
  const text = signal('');
  const check = (name: string): Observable<string> =>
    rule.test(name)
      ? from(ask(name)).pipe(
          map((answer) => describe(name, answer)),
          // Only a convenience: sending the form checks again.
          catchError(() => of('')),
        )
      : of('');
  control.valueChanges
    .pipe(
      // The old answer is not about the new name.
      tap(() => text.set('')),
      // The API allows 30 checks a minute.
      debounceTime(500),
      switchMap((name) => check(name.trim())),
      takeUntilDestroyed(),
    )
    .subscribe((answer) => text.set(answer));
  return text.asReadonly();
}

function describe(name: string, { available, reason }: NameAvailabilityResponse): string {
  if (available) {
    return `${name} is available.`;
  }
  return reason === 'taken' ? `${name} is already taken.` : `${name} cannot be used.`;
}
