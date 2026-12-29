import { Component, input } from '@angular/core';
import { Badge } from '../ui/badge';
import { Icon } from '../ui/icon';

/** What the labels of a post are read from; a post of the API fits. */
export interface LabelledPost {
  readonly nsfw: boolean;
  readonly community_nsfw: boolean;
  readonly spoiler: boolean;
  readonly locked_at: string | null;
  readonly pinned_at: string | null;
  readonly flair: { readonly text: string } | null;
  readonly removed?: true;
}

/** Whether the content of a post is hidden until the reader asks for it. */
export function isCovered(post: LabelledPost): boolean {
  return post.nsfw || post.community_nsfw || post.spoiler;
}

/** The badges of a post. Empty, and takes no space, without any. */
@Component({
  selector: 'app-post-labels',
  imports: [Badge, Icon],
  template: `
    @if (post().removed) {
      <app-badge tone="danger">Removed</app-badge>
    }
    @if (post().nsfw || post().community_nsfw) {
      <app-badge tone="danger">NSFW</app-badge>
    }
    @if (post().spoiler) {
      <app-badge tone="warning">Spoiler</app-badge>
    }
    @if (post().pinned_at) {
      <app-badge tone="accent"><app-icon name="keep" />Pinned</app-badge>
    }
    @if (post().locked_at) {
      <app-badge><app-icon name="lock" />Locked</app-badge>
    }
    @if (post().flair; as flair) {
      <app-badge>{{ flair.text }}</app-badge>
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
export class PostLabels {
  readonly post = input.required<LabelledPost>();
}
