import { NotificationResponse } from '../api/generated/models';
import { formatUnreadCount, presentNotification } from './notification-presentation';

function notification(overrides: Partial<NotificationResponse> = {}): NotificationResponse {
  return {
    id: 'n-1',
    type: 'post_comment',
    actor_username: 'kim',
    subject_type: 'comment',
    subject_id: 'c-42',
    community_id: 'com-1',
    community_name: 'gardening',
    metadata: {
      post_id: 'p-7',
      post_title: 'Spring tomatoes',
      excerpt: 'Nice seedlings!',
    },
    read_at: null,
    created_at: '2026-12-29T01:00:00.000Z',
    ...overrides,
  };
}

describe('presentNotification', () => {
  it('links post comments, replies, and comment mentions to the post with comment fragment', () => {
    const postComment = presentNotification(notification());
    expect(postComment.summary).toBe('@kim commented on your post: Spring tomatoes');
    expect(postComment.detail).toBe('Nice seedlings!');
    expect(postComment.link).toEqual({
      label: 'View comment',
      commands: ['/posts', 'p-7'],
      fragment: 'comment-c-42',
    });

    const reply = presentNotification(notification({ type: 'comment_reply', subject_id: 'c-99' }));
    expect(reply.summary).toBe('@kim replied to your comment on Spring tomatoes');
    expect(reply.link).toEqual({
      label: 'View comment',
      commands: ['/posts', 'p-7'],
      fragment: 'comment-c-99',
    });

    const mention = presentNotification(notification({ type: 'mention', subject_id: 'c-55' }));
    expect(mention.summary).toBe('@kim mentioned you in a comment on Spring tomatoes');
    expect(mention.link).toEqual({
      label: 'View comment',
      commands: ['/posts', 'p-7'],
      fragment: 'comment-c-55',
    });
  });

  it('links community posts and post mentions directly to the post', () => {
    const post = presentNotification(
      notification({
        type: 'community_post',
        subject_type: 'post',
        subject_id: 'p-12',
        metadata: { post_title: 'Mulch guide', excerpt: 'Use straw.' },
      }),
    );
    expect(post.summary).toBe('@kim posted in c/gardening: Mulch guide');
    expect(post.link).toEqual({ label: 'View post', commands: ['/posts', 'p-12'] });

    const mention = presentNotification(
      notification({
        type: 'mention',
        subject_type: 'post',
        subject_id: 'p-15',
        metadata: { post_title: 'Hello @sam' },
      }),
    );
    expect(mention.summary).toBe('@kim mentioned you in a post on Hello @sam');
    expect(mention.link).toEqual({ label: 'View post', commands: ['/posts', 'p-15'] });
  });

  it('drops unsafe identifiers instead of constructing broken routes', () => {
    const bad = presentNotification(
      notification({
        subject_id: '../evil',
        metadata: { post_id: 'p/../../admin' },
      }),
    );
    expect(bad.link).toBeNull();
  });

  it('formats moderation, community, modmail, follower, and appeal notifications', () => {
    expect(
      presentNotification(
        notification({
          type: 'report_resolved',
          actor_username: null,
          subject_type: 'report',
          community_name: null,
          metadata: { status: 'resolved' },
        }),
      ).summary,
    ).toBe('Your report was resolved.');

    const restricted = presentNotification(
      notification({
        type: 'restriction_applied',
        actor_username: null,
        subject_type: 'restriction',
        community_name: null,
        metadata: { restriction_type: 'suspension', expires_at: '2026-12-30T00:00:00.000Z' },
      }),
    );
    expect(restricted.summary).toBe('Your account was suspended.');
    expect(restricted.link).toEqual({
      label: 'View restriction',
      commands: ['/account/restricted'],
    });

    const lifted = presentNotification(
      notification({
        type: 'restriction_lifted',
        actor_username: null,
        subject_type: 'restriction',
        community_name: null,
        metadata: { restriction_type: 'ban' },
      }),
    );
    expect(lifted.summary).toBe('Your ban was lifted.');
    expect(lifted.link).toBeNull();

    const removed = presentNotification(
      notification({
        type: 'content_removed',
        actor_username: null,
        subject_type: 'post',
        metadata: {
          post_title: 'Off-topic',
          removal_reason_title: 'Rule 2',
          removal_reason_message: 'Keep it on gardening.',
        },
      }),
    );
    expect(removed.summary).toBe('Your post was removed in c/gardening.');
    expect(removed.note).toBe('Rule 2 — Keep it on gardening.');
    expect(removed.link).toBeNull();

    expect(
      presentNotification(
        notification({
          type: 'community_ownership_transferred',
          subject_type: 'community',
          metadata: {},
        }),
      ).summary,
    ).toBe('@kim transferred ownership of c/gardening to you.');

    expect(
      presentNotification(
        notification({
          type: 'community_moderator_left',
          subject_type: 'community',
          metadata: {},
        }),
      ).summary,
    ).toBe('@kim stepped down as a moderator of c/gardening.');

    expect(
      presentNotification(
        notification({
          type: 'community_ownership_assigned',
          actor_username: null,
          subject_type: 'community',
          metadata: {},
        }),
      ).summary,
    ).toBe('You were made the owner of c/gardening.');

    expect(
      presentNotification(
        notification({
          type: 'community_ownership_revoked',
          actor_username: null,
          subject_type: 'community',
          metadata: {},
        }),
      ).summary,
    ).toBe('You are no longer the owner of c/gardening.');

    expect(
      presentNotification(
        notification({
          type: 'community_moderator_assigned',
          actor_username: null,
          subject_type: 'community',
          metadata: {},
        }),
      ).summary,
    ).toBe('You were made a moderator of c/gardening.');

    expect(
      presentNotification(
        notification({
          type: 'modmail_message',
          actor_username: null,
          subject_type: 'modmail_message',
          metadata: { sender: 'moderators', thread_subject: 'Question', excerpt: 'Hi there' },
        }),
      ).summary,
    ).toBe('Moderators of c/gardening sent a message: Question');

    expect(
      presentNotification(
        notification({
          type: 'modmail_message',
          actor_username: null,
          subject_type: 'modmail_message',
          metadata: { sender: 'user', from_username: 'alex', thread_subject: 'Help' },
        }),
      ).summary,
    ).toBe('@alex sent a modmail message in c/gardening: Help');

    const follower = presentNotification(
      notification({
        type: 'new_follower',
        subject_type: 'user',
        subject_id: 'u-9',
        community_name: null,
        metadata: {},
      }),
    );
    expect(follower.summary).toBe('@kim started following you.');
    expect(follower.link).toBeNull();

    const appeal = presentNotification(
      notification({
        type: 'appeal_decided',
        actor_username: null,
        subject_type: 'appeal',
        community_name: null,
        metadata: { status: 'approved', decision_note: 'Reversed on review.' },
      }),
    );
    expect(appeal.summary).toBe('Your appeal was approved.');
    expect(appeal.note).toBe('Reversed on review.');
  });

  it('caps badge text at 99+', () => {
    expect(formatUnreadCount(0)).toBe('0');
    expect(formatUnreadCount(1)).toBe('1');
    expect(formatUnreadCount(99)).toBe('99');
    expect(formatUnreadCount(100)).toBe('99+');
  });
});
