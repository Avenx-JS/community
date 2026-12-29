import { Component, computed, inject, input } from '@angular/core';
import { MatCard } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { Byline } from '../../shared/content/byline';
import { MentionText } from '../../shared/content/mention-text';
import { isCovered, PostLabels } from '../../shared/content/post-labels';
import { Avatar } from '../../shared/ui/avatar';
import { Icon } from '../../shared/ui/icon';
import { PostResponse } from '../api/generated/models';
import { MediaUrls } from '../api/media-urls';
import { VoteButtons } from '../votes/vote-buttons';

/** A post in a list: where it is from, its title, a little of it, and the votes. */
@Component({
  selector: 'app-post-card',
  imports: [Avatar, Byline, Icon, MatCard, MentionText, PostLabels, RouterLink, VoteButtons],
  template: `
    <mat-card appearance="outlined">
      <article [attr.aria-labelledby]="headingId()">
        <div class="where">
          @if (showCommunity()) {
            <app-avatar shape="square" [name]="post().community_name" />
            <p>
              <a class="community" [routerLink]="['/communities', post().community_name]">{{
                post().community_name
              }}</a>
              <app-byline [author]="post().author_username" [createdAt]="post().created_at" />
            </p>
          } @else {
            <app-avatar [name]="post().author_username ?? '?'" />
            <p><app-byline [author]="post().author_username" [createdAt]="post().created_at" /></p>
          }
        </div>
        <h2 [id]="headingId()">
          <a [routerLink]="['/posts', post().id]">{{ post().title }}</a>
        </h2>
        <app-post-labels [post]="post()" />
        @if (excerpt(); as excerpt) {
          <p class="excerpt" [class.link]="isLinkExcerpt()">
            @if (isLinkExcerpt()) {
              <app-icon name="link" />
              {{ excerpt }}
            } @else {
              <app-mention-text [text]="excerpt" />
            }
          </p>
        }
        @if (picture(); as picture) {
          <img
            alt=""
            loading="lazy"
            [src]="picture.src"
            [attr.width]="picture.width"
            [attr.height]="picture.height"
          />
        }
        <app-vote-buttons target="post" [item]="post()" [label]="'Vote on ' + post().title" />
      </article>
    </mat-card>
  `,
  // The link of the title covers the card, so that a click anywhere opens the
  // post. What has a purpose of its own lies above it.
  styles: `
    mat-card {
      position: relative;
      transition: border-color 150ms;
    }
    mat-card:hover {
      border-color: var(--mat-sys-outline);
    }
    article {
      display: grid;
      gap: var(--space-3);
      padding: var(--space-4) var(--space-4) var(--space-3);
      overflow-wrap: anywhere;
    }
    .where {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      line-height: 1.35;
    }
    .community {
      display: block;
      inline-size: fit-content;
      color: var(--mat-sys-on-surface);
      font-size: 0.9375rem;
      font-weight: 650;
      text-decoration: none;
    }
    .community:hover {
      text-decoration: underline;
    }
    h2 a {
      color: var(--mat-sys-on-surface);
      text-decoration: none;
    }
    h2 a::after {
      position: absolute;
      inset: 0;
      border-radius: inherit;
      content: '';
    }
    .where a,
    app-byline,
    app-mention-text,
    app-vote-buttons {
      position: relative;
      z-index: 1;
    }
    app-mention-text,
    app-byline {
      pointer-events: none;
    }
    app-vote-buttons {
      justify-self: start;
    }
    .excerpt {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      color: var(--mat-sys-on-surface-variant);
    }
    .excerpt.link {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
    img {
      inline-size: 100%;
      block-size: auto;
      max-block-size: 26rem;
      border-radius: 14px;
      background: var(--mat-sys-surface-container);
      object-fit: cover;
    }
    @media (min-width: 40rem) {
      article {
        padding: var(--space-6) var(--space-6) var(--space-4);
      }
    }
  `,
})
export class PostCard {
  private readonly mediaUrls = inject(MediaUrls);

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

  protected readonly picture = computed(() => {
    const post = this.post();
    return isCovered(post) || post.media?.kind !== 'image'
      ? null
      : {
          src: this.mediaUrls.of(post.media),
          width: post.media.width,
          height: post.media.height,
        };
  });
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
