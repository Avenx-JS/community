import { Component, computed, input, linkedSignal } from '@angular/core';

/**
 * The picture of a user or community, or the first letter of the name. Hidden
 * from screen readers: always put the name next to it.
 */
@Component({
  selector: 'app-avatar',
  template: `
    @if (src() && !failed()) {
      <img alt="" [src]="src()" (error)="failed.set(true)" />
    } @else {
      {{ initial() }}
    }
  `,
  host: { 'aria-hidden': 'true', '[attr.data-size]': 'size()' },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      inline-size: 2rem;
      block-size: 2rem;
      overflow: hidden;
      border-radius: var(--radius-full);
      background: var(--color-accent-soft);
      color: var(--color-link);
      font-weight: var(--weight-bold);
      line-height: 1;
      user-select: none;
    }
    :host([data-size='large']) {
      inline-size: 4.5rem;
      block-size: 4.5rem;
      font-size: var(--text-xl);
    }
    img {
      inline-size: 100%;
      block-size: 100%;
      object-fit: cover;
    }
  `,
})
export class Avatar {
  readonly name = input.required<string>();
  /** Ready to load: pass the `url` of a media object through `MediaUrls` (core/api). */
  readonly src = input<string | null>(null);
  readonly size = input<'small' | 'large'>('small');

  // A new picture gets a new chance.
  protected readonly failed = linkedSignal({ source: this.src, computation: () => false });
  // By code point: half an emoji would be unreadable.
  protected readonly initial = computed(() => ([...this.name().trim()][0] ?? '?').toUpperCase());
}
