import { Component, inject } from '@angular/core';
import { isDraft, LEGAL_DETAILS } from './legal-details';

/** Says whether the text is in force or still a draft. */
@Component({
  selector: 'app-legal-status',
  template: `
    @if (draft) {
      <p class="notice">
        This is a draft. The maintainers have not finished reviewing it, and the marked details are
        still open.
      </p>
    } @else {
      <p>Last reviewed on {{ details.reviewedOn }}.</p>
    }
  `,
  // A block, so that the distance of `stack` applies.
  styles: `
    :host {
      display: block;
    }
  `,
})
export class LegalStatus {
  protected readonly details = inject(LEGAL_DETAILS);
  protected readonly draft = isDraft(this.details);
}
