import { Component, input } from '@angular/core';
import { CommunityResponse } from '../../core/api/generated/models';
import { Badge } from '../../shared/ui/badge';

/** Says who may read and join a community, unless everyone may. */
@Component({
  selector: 'app-community-badges',
  imports: [Badge],
  template: `
    @switch (community().visibility) {
      @case ('restricted') {
        <app-badge>Restricted</app-badge>
      }
      @case ('private') {
        <app-badge>Private</app-badge>
      }
    }
    @if (community().nsfw) {
      <app-badge tone="danger">NSFW</app-badge>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    :host(:empty) {
      display: none;
    }
  `,
})
export class CommunityBadges {
  readonly community = input.required<Pick<CommunityResponse, 'visibility' | 'nsfw'>>();
}
