import { Component, computed, input } from '@angular/core';
import { ICONS } from './icon-paths';

export type IconName = keyof typeof ICONS;

/**
 * A Material Symbols icon, drawn in the current text colour at 1.25em. Always
 * decorative: the control it sits in carries the accessible name. In a Material
 * component it goes where `<mat-icon>` would, with the attribute of the slot,
 * such as `matButtonIcon`, `matMenuItemIcon` or `matPrefix`.
 */
@Component({
  selector: 'app-icon',
  template: `
    <svg viewBox="0 -960 960 960" aria-hidden="true" focusable="false">
      <path [attr.d]="path()" />
    </svg>
  `,
  // mat-icon: Material sizes and spaces it by this class.
  host: {
    class: 'mat-icon',
    '[attr.data-icon]': 'name()',
    '[attr.data-filled]': 'filled()',
  },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      line-height: 0;
      vertical-align: middle;
    }
    svg {
      inline-size: 1.25em;
      block-size: 1.25em;
      fill: currentColor;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  /** The filled form, for a chosen state such as one's own vote. */
  readonly filled = input(false);

  protected readonly path = computed(() => {
    const icon: { readonly outlined: string; readonly filled?: string } = ICONS[this.name()];
    return (this.filled() && icon.filled) || icon.outlined;
  });
}
