import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RelativeTime } from './relative-time';

/** Who wrote something and when. */
@Component({
  selector: 'app-byline',
  imports: [DatePipe, RelativeTime, RouterLink],
  template: `
    @if (author(); as author) {
      <a class="author" [routerLink]="['/users', author]">{{ author }}</a>
    } @else {
      <span class="author">deleted user</span>
    }
    <span aria-hidden="true"> · </span>
    <time [attr.datetime]="createdAt()" [title]="createdAt() | date: 'medium'">{{
      createdAt() | relativeTime
    }}</time>
    @if (editedAt(); as editedAt) {
      <span aria-hidden="true"> · </span>
      <span [title]="'Edited ' + (editedAt | date: 'medium')">edited</span>
    }
  `,
  styles: `
    a {
      pointer-events: auto;
    }
    :host {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    .author {
      color: var(--mat-sys-on-surface);
      font-weight: 600;
      text-decoration: none;
    }
    a.author:hover {
      text-decoration: underline;
    }
  `,
})
export class Byline {
  /** Null for a deleted account. */
  readonly author = input.required<string | null>();
  readonly createdAt = input.required<string>();
  readonly editedAt = input<string | null>(null);
}
