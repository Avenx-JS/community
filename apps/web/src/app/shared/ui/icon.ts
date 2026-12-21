import { Component, computed, input } from '@angular/core';

// Material Symbols Outlined, weight 400, by Google, under the Apache License 2.0
// (https://github.com/google/material-design-icons). The paths are copied
// unchanged from @material-symbols/svg-400 0.51.0: `outlined/<name>.svg` and,
// for filled, `outlined/<name>-fill.svg`.
const ICONS = {
  thumb_up: {
    outlined:
      'M716-120H272v-512l278-288 39 31q6 5 9 14t3 22v10l-45 211h299q24 0 42 18t18 42v81.84q0 7.16 1.5 14.66T915-461L789-171q-8.88 21.25-29.59 36.12Q738.69-120 716-120Zm-384-60h397l126-299v-93H482l53-249-203 214v427Zm0-427v427-427Zm-60-25v60H139v392h133v60H79v-512h193Z',
    filled:
      'M721-120H254v-512l278-288 33 26q11 8 14.5 18t3.5 23v10l-45 211h322q23 0 41.5 18.5T920-572v82q0 11-2.5 25.5T910-439L794-171q-9 21-29.5 36T721-120ZM194-632v512H80v-512h114Z',
  },
  thumb_down: {
    outlined:
      'M242-840h444v512L408-40l-39-31q-6-5-9-14t-3-22v-10l45-211H103q-24 0-42-18t-18-42v-81.84q0-7.16-1.5-14.66T43-499l126-290q8.88-21.25 29.59-36.13Q219.31-840 242-840Zm384 60H229L103-481v93h373l-53 249 203-214v-427Zm0 427v-427 427Zm60 25v-60h133v-392H686v-60h193v512H686Z',
    filled:
      'M239-840h467v512L428-40l-33-26q-11-8-14.5-18t-3.5-23v-10l45-211H100q-23 0-41.5-18.5T40-388v-82q0-11 2.5-25.5T50-521l116-268q9-21 29.5-36t43.5-15Zm527 512v-512h114v512H766Z',
  },
} as const;

export type IconName = keyof typeof ICONS;

/**
 * A Material Symbols icon, drawn in the current text colour at 1.25em. Always
 * decorative: the control it sits in carries the accessible name.
 */
@Component({
  selector: 'app-icon',
  template: `
    <svg viewBox="0 -960 960 960" aria-hidden="true" focusable="false">
      <path [attr.d]="path()" />
    </svg>
  `,
  host: { '[attr.data-icon]': 'name()', '[attr.data-filled]': 'filled()' },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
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

  protected readonly path = computed(
    () => ICONS[this.name()][this.filled() ? 'filled' : 'outlined'],
  );
}
