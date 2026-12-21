import {
  CommentReplyResponse,
  CommentResponse,
  PostResponse,
} from '../../core/api/generated/models';

/** Fixtures for the specs of this feature. */

export function post(id: string, changes: Partial<PostResponse> = {}): PostResponse {
  return {
    id,
    title: `Title of ${id}`,
    content: `Text of ${id}`,
    type: 'text',
    author_id: 'u-2',
    author_username: 'kim',
    community_id: 'c-1',
    community_name: 'gardening',
    community_nsfw: false,
    created_at: '2026-12-01T10:00:00.000Z',
    edited_at: null,
    locked_at: null,
    locked_by: null,
    pinned_at: null,
    pinned_by: null,
    score: 3,
    upvotes: 4,
    downvotes: 1,
    own_vote: null,
    saved: false,
    media: null,
    flair: null,
    nsfw: false,
    spoiler: false,
    ...changes,
  };
}

export function comment(id: string, changes: Partial<CommentResponse> = {}): CommentResponse {
  return {
    id,
    post_id: 'p-1',
    parent_id: null,
    author_id: 'u-2',
    author_username: 'kim',
    content: `Text of ${id}`,
    created_at: '2026-12-02T10:00:00.000Z',
    edited_at: null,
    locked_at: null,
    locked_by: null,
    score: 1,
    upvotes: 1,
    downvotes: 0,
    own_vote: null,
    replies: [],
    ...changes,
  };
}

export function reply(
  id: string,
  changes: Partial<CommentReplyResponse> = {},
): CommentReplyResponse {
  const { replies, ...rest } = comment(id);
  return { ...rest, reply_count: replies.length, ...changes };
}

export function page(items: CommentReplyResponse[], total = items.length, pageNumber = 1) {
  return { items, total, page: pageNumber, limit: 50, sort: 'oldest' as const };
}
