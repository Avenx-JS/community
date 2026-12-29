import { Pipe, PipeTransform } from '@angular/core';

const UNITS = [
  ['minute', 60],
  ['hour', 60 * 60],
  ['day', 24 * 60 * 60],
  ['week', 7 * 24 * 60 * 60],
] as const;
// "4 weeks ago" is still easy to place; after that a date is.
const LAST_RELATIVE = 5 * 7 * 24 * 60 * 60;

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'always' });
const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

/**
 * "5 minutes ago", or the date if it is long ago. Put the exact time in the
 * `title`. It does not change while the page is open.
 */
@Pipe({ name: 'relativeTime' })
export class RelativeTime implements PipeTransform {
  transform(value: string): string {
    const time = Date.parse(value);
    // The clock of this device may be behind that of the server.
    const seconds = Math.max(0, (Date.now() - time) / 1000);
    if (seconds < 60) {
      return 'just now';
    }
    if (seconds >= LAST_RELATIVE) {
      return date.format(time);
    }
    const [unit, size] = UNITS.filter(([, length]) => seconds >= length).at(-1) ?? UNITS[0];
    return relative.format(-Math.floor(seconds / size), unit);
  }
}
