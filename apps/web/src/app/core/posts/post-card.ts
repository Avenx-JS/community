import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PostResponse } from '../api/generated/models';
import { VoteButtons } from '../votes/vote-buttons';
import { Byline } from '../../shared/content/byline';
import { MentionText } from '../../shared/content/mention-text';
import { isCovered, PostLabels } from '../../shared/content/post-labels';

/** A post in a list: where it is from, its title, a little of it, and the votes. */
@Component({
  selector: 'app-post-card',
  imports: [Byline, MentionText, PostLabels, RouterLink, VoteButtons],
  template: `
    <article [attr.aria-labelledby]="headingId()">
      <p class="where">
        @if (showCommunity()) {
          <a class="community" [routerLink]="['/communities', post().community_name]">{{
            post().community_name
          }}</a>
          <span aria-hidden="true"> · </span>
        }
        <app-byline [author]="post().author_username" [createdAt]="post().created_at" />
      </p>
      <h2 [id]="headingId()">
        <a [routerLink]="['/posts', post().id]">{{ post().title }}</a>
      </h2>
      <app-post-labels [post]="post()" />
      @if (excerpt(); as excerpt) {
        <p class="excerpt">
          @if (isLinkExcerpt()) {
            {{ excerpt }}
          } @else {
            <app-mention-text [text]="excerpt" />
          }
        </p>
      }
      <app-vote-buttons target="post" [item]="post()" [label]="'Vote on ' + post().title" />
    </article>
  `,
  styles: `
    article {
      display: grid;
      gap: var(--space-2);
      padding: var(--space-4);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-md);
      background: var(--color-surface);
    }
    .where {
      color: var(--color-muted);
      font-size: var(--text-sm);
    }
    .community {
      color: inherit;
      font-weight: var(--weight-medium);
    }
    h2 {
      font-size: var(--text-lg);
    }
    h2 a {
      color: var(--color-text);
      text-decoration: none;
    }
    h2 a:hover {
      text-decoration: underline;
    }
    .excerpt {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      white-space: pre-line;
    }
  `,
})
export class PostCard {
  readonly post = input.required<PostResponse>();
  /** False on the page of the community itself. */
  readonly showCommunity = input(true);

  protected readonly headingId = computed(() => `post-${this.post().id}`);

  protected readonly isLinkExcerpt = computed(() => {
    const post = this.post();
    return post.type === 'link' || (post.type === 'media' && !post.media);
  });

  // Labelled content stays hidden in the list; the post page asks first.
  protected readonly excerpt = computed(() => {
    const post = this.post();
    if (isCovered(post) || !post.content) {
      return null;
    }
    if (this.isLinkExcerpt()) {
      return `Link to ${hostOf(post.content)}`;
    }
    return post.content;
  });
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
