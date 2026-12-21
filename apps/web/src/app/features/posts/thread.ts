import { computed, inject, Injectable, signal } from '@angular/core';
import { Api } from '../../core/api/generated/api';
import { commentsFindReplies } from '../../core/api/generated/fn/comments/comments-find-replies';
import { postsGetComments } from '../../core/api/generated/fn/posts/posts-get-comments';
import { postsGetTopLevelComments } from '../../core/api/generated/fn/posts/posts-get-top-level-comments';
import {
  CommentReplyListResponse,
  CommentReplyResponse,
  CommentResponse,
  CommentTombstoneResponse,
} from '../../core/api/generated/models';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { ErrorDescription } from '../../shared/states/error-state';

/** Replies loaded per click on "more". */
export const PAGE_SIZE = 50;

/** A comment of either route, without its replies, which are in `ThreadNode.replies`. */
export type ThreadComment =
  | Omit<CommentResponse, 'replies'>
  | Omit<CommentTombstoneResponse, 'replies'>
  | CommentReplyResponse;

/** A comment removed by a moderator, as everyone but moderators sees it. */
export type Tombstone = Omit<CommentTombstoneResponse, 'replies'>;

export function isTombstone(comment: ThreadComment): comment is Tombstone {
  return !('content' in comment);
}

export interface ThreadNode {
  readonly comment: ThreadComment;
  readonly replies: Branch;
}

type FetchPage = (page: number) => Promise<CommentReplyListResponse>;

/**
 * The replies to a comment, or the comments of a post. Either all of them are
 * there, or they come a page at a time through `loadMore`.
 */
export class Branch {
  private readonly loaded = signal<readonly ThreadNode[]>([]);
  private readonly added = signal<readonly ThreadNode[]>([]);
  private pages = 0;

  /** Oldest first; what the user wrote here comes last until a page brings it. */
  readonly nodes = computed(() => {
    const loaded = this.loaded();
    const ids = new Set(loaded.map((node) => node.comment.id));
    return [...loaded, ...this.added().filter((node) => !ids.has(node.comment.id))];
  });
  /** How many are not loaded yet. */
  readonly remaining = signal(0);
  readonly busy = signal(false);
  readonly error = signal<ErrorDescription | null>(null);

  constructor(
    private readonly fetchPage: FetchPage | null = null,
    remaining = 0,
    nodes: readonly ThreadNode[] = [],
  ) {
    this.remaining.set(remaining);
    this.loaded.set(nodes);
  }

  /** A comment the user has just published. */
  add(comment: CommentResponse): ThreadNode {
    const node = { comment, replies: new Branch() };
    this.added.update((added) => [...added, node]);
    return node;
  }

  /** For a click: a failure is shown in `error`. */
  async loadMore(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.loadNext();
    } catch (error) {
      this.error.set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }

  /** Rejects if the page cannot be loaded. */
  async loadNext(): Promise<void> {
    if (!this.fetchPage) {
      return;
    }
    const page = await this.fetchPage(this.pages + 1);
    this.pages += 1;
    const known = new Set(this.loaded().map((node) => node.comment.id));
    const fresh = page.items.filter((item) => !known.has(item.id));
    this.loaded.update((loaded) => [...loaded, ...fresh.map((item) => this.toNode(item))]);
    this.remaining.set(Math.max(0, page.total - this.pages * page.limit));
  }

  private toNode(item: CommentReplyResponse): ThreadNode {
    return { comment: item, replies: this.childBranch(item) };
  }

  /** Set by `Threads` for the branches it pages. */
  childBranch: (item: CommentReplyResponse) => Branch = () => new Branch();
}

/**
 * Loads the comments of a post. The whole tree comes in one answer, with
 * removed comments as placeholders. A tree of more than 500 comments the API
 * refuses; then they come a page at a time, without the removed ones.
 */
@Injectable({ providedIn: 'root' })
export class Threads {
  private readonly api = inject(Api);

  async load(postId: string): Promise<Branch> {
    try {
      const { comments } = await this.api.invoke(postsGetComments, { postId });
      return new Branch(null, 0, comments.map(toTreeNode));
    } catch (error) {
      if (failureOf(error).kind !== 'too-large') {
        throw error;
      }
    }
    const root = this.paged((page) =>
      this.api.invoke(postsGetTopLevelComments, { postId, page, limit: PAGE_SIZE }),
    );
    await root.loadNext();
    return root;
  }

  private paged(fetchPage: FetchPage, remaining = 0): Branch {
    const branch = new Branch(fetchPage, remaining);
    branch.childBranch = (item) =>
      this.paged(
        (page) => this.api.invoke(commentsFindReplies, { id: item.id, page, limit: PAGE_SIZE }),
        item.reply_count,
      );
    return branch;
  }
}

function toTreeNode(comment: CommentResponse | CommentTombstoneResponse): ThreadNode {
  const { replies, ...rest } = comment;
  return { comment: rest, replies: new Branch(null, 0, replies.map(toTreeNode)) };
}
