import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export type MentionSegment =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'mention'; readonly username: string };

interface Range {
  readonly start: number;
  readonly end: number;
}

// Mirrors apps/api/src/notifications/mentions.ts so linked handles match the
// usernames the API treats as mentions.
const MENTION = /(?<![\w@])@([a-zA-Z0-9_]{3,50})\b/g;
const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const INLINE_CODE = /(`+)[\s\S]*?(?<!`)\1(?!`)/g;

function fencedCodeRanges(text: string): Range[] {
  const ranges: Range[] = [];
  let fence: { char: string; length: number; start: number } | null = null;
  let offset = 0;
  for (const line of text.split(/(\r?\n)/)) {
    if (line === '\n' || line === '\r\n') {
      offset += line.length;
      continue;
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (
        marker &&
        marker[1][0] === fence.char &&
        marker[1].length >= fence.length &&
        /^ {0,3}[`~]+\s*$/.test(line)
      ) {
        ranges.push({ start: fence.start, end: offset + line.length });
        fence = null;
      }
    } else if (marker) {
      fence = { char: marker[1][0], length: marker[1].length, start: offset };
    }
    offset += line.length;
  }
  if (fence) {
    ranges.push({ start: fence.start, end: text.length });
  }
  return ranges;
}

function matchRanges(text: string, pattern: RegExp): Range[] {
  const ranges: Range[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match.index !== undefined) {
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return ranges;
}

function mergeRanges(ranges: Range[]): Range[] {
  if (ranges.length === 0) {
    return [];
  }
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Range[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (current.start <= last.end) {
      merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, current.end) };
    } else {
      merged.push(current);
    }
  }
  return merged;
}

/** Splits user-written text into literal segments and @username mention links. */
export function splitMentions(text: string): MentionSegment[] {
  const excluded = mergeRanges([
    ...fencedCodeRanges(text),
    ...matchRanges(text, INLINE_CODE),
    ...matchRanges(text, URL_PATTERN),
  ]);
  const segments: MentionSegment[] = [];
  const pushText = (value: string) => {
    if (!value) {
      return;
    }
    const last = segments[segments.length - 1];
    if (last?.kind === 'text') {
      segments[segments.length - 1] = { kind: 'text', value: last.value + value };
    } else {
      segments.push({ kind: 'text', value });
    }
  };
  const scanProse = (start: number, end: number) => {
    if (start >= end) {
      return;
    }
    const slice = text.slice(start, end);
    let cursor = 0;
    for (const match of slice.matchAll(MENTION)) {
      const index = match.index ?? 0;
      pushText(slice.slice(cursor, index));
      segments.push({ kind: 'mention', username: match[1] });
      cursor = index + match[0].length;
    }
    pushText(slice.slice(cursor));
  };

  let cursor = 0;
  for (const range of excluded) {
    scanProse(cursor, range.start);
    pushText(text.slice(range.start, range.end));
    cursor = range.end;
  }
  scanProse(cursor, text.length);
  return segments;
}

/** Renders user text safely via interpolation while linking @mentions to profiles. */
@Component({
  selector: 'app-mention-text',
  imports: [RouterLink],
  template: `@for (segment of segments(); track $index) {
    @if (segment.kind === 'mention') {
      <a [routerLink]="['/users', segment.username]">&#64;{{ segment.username }}</a>
    } @else {
      <span [textContent]="segment.value"></span>
    }
  }`,
  styles: `
    a {
      pointer-events: auto;
      color: var(--mat-sys-primary);
      font-weight: 600;
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
    }
  `,
})
export class MentionText {
  readonly text = input.required<string>();
  protected readonly segments = computed(() => splitMentions(this.text()));
}
