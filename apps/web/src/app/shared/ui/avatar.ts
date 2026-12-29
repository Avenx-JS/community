import { Component, computed, input, linkedSignal } from '@angular/core';
import { hueOf } from './hue';

/**
 * The picture of a user or community, or the first letter of the name in a
 * colour of its own. Hidden from screen readers: always put the name next to it.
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
  host: {
    'aria-hidden': 'true',
    '[attr.data-size]': 'size()',
    '[attr.data-shape]': 'shape()',
    '[style.--hue]': 'hue()',
  },
  // The lightness alone gives the letter a contrast of more than 5:1 at every hue.
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      inline-size: 2.25rem;
      block-size: 2.25rem;
      overflow: hidden;
      border-radius: 50%;
      background: light-dark(oklch(0.9 0.06 var(--hue)), oklch(0.38 0.09 var(--hue)));
      color: light-dark(oklch(0.4 0.13 var(--hue)), oklch(0.92 0.05 var(--hue)));
      font-size: 1rem;
      font-weight: 700;
      line-height: 1;
      user-select: none;
    }
    :host([data-shape='square']) {
      border-radius: 28%;
    }
    :host([data-size='medium']) {
      inline-size: 3rem;
      block-size: 3rem;
      font-size: 1.375rem;
    }
    :host([data-size='large']) {
      inline-size: 6rem;
      block-size: 6rem;
      font-size: 2.5rem;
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
  readonly size = input<'small' | 'medium' | 'large'>('small');
  /** Round for a person, square for a community. */
  readonly shape = input<'round' | 'square'>('round');

  // A new picture gets a new chance.
  protected readonly failed = linkedSignal({ source: this.src, computation: () => false });
  protected readonly hue = computed(() => hueOf(this.name()));
  // By code point: half an emoji would be unreadable.
  protected readonly initial = computed(() => ([...this.name().trim()][0] ?? '?').toUpperCase());
}
