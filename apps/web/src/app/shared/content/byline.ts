import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Who wrote something and when. */
@Component({
  selector: 'app-byline',
  imports: [DatePipe, RouterLink],
  template: `
    @if (author(); as author) {
      <a class="author" [routerLink]="['/users', author]">{{ author }}</a>
    } @else {
      <span class="author">deleted user</span>
    }
    <span aria-hidden="true"> · </span>
    <time [attr.datetime]="createdAt()">{{ createdAt() | date: 'medium' }}</time>
    @if (editedAt(); as editedAt) {
      <span aria-hidden="true"> · </span>
      <span [title]="'Edited ' + (editedAt | date: 'medium')">edited</span>
    }
  `,
  styles: `
    :host {
      color: var(--color-muted);
      font-size: var(--text-sm);
    }
    .author {
      color: var(--color-text);
      font-weight: var(--weight-medium);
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
