// Angles of oklch() that are easy to tell apart, without the muddy yellows.
const HUES = [20, 50, 145, 175, 205, 235, 265, 295, 325, 350] as const;

/** A colour angle for a name, the same for every visitor and everywhere on the page. */
export function hueOf(name: string): number {
  // FNV-1a: similar names still get different colours.
  let hash = 0x811c9dc5;
  for (const character of name.toLowerCase()) {
    hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  }
  return HUES[(hash >>> 8) % HUES.length];
}
