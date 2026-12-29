import { NotificationResponse } from '../api/generated/models';

export interface NotificationLink {
  readonly label: string;
  readonly commands: readonly string[];
  readonly fragment?: string;
}

export interface NotificationPresentation {
  readonly summary: string;
  readonly detail: string | null;
  readonly note: string | null;
  readonly link: NotificationLink | null;
}

const IDENTIFIER_PATTERN = /^[A-Za-z0-9_-]{1,36}$/;

function safeId(value: string | undefined): string | null {
  return value && IDENTIFIER_PATTERN.test(value) ? value : null;
}

function actorLabel(notification: NotificationResponse): string {
  return notification.actor_username ? `@${notification.actor_username}` : 'Someone';
}

function communityLabel(notification: NotificationResponse): string {
  return notification.community_name ? `c/${notification.community_name}` : 'a community';
}

function metaField(notification: NotificationResponse, key: string): string | null {
  const value = notification.metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function postLink(postId: string | null, label = 'View post'): NotificationLink | null {
  return postId ? { label, commands: ['/posts', postId] } : null;
}

function commentLink(postId: string | null, commentId: string | null): NotificationLink | null {
  if (!postId) {
    return null;
  }
  if (!commentId) {
    return { label: 'View post', commands: ['/posts', postId] };
  }
  return { label: 'View comment', commands: ['/posts', postId], fragment: `comment-${commentId}` };
}

function joinParts(parts: ReadonlyArray<string | null>): string | null {
  const present = parts.filter((part): part is string => part !== null);
  return present.length > 0 ? present.join(' — ') : null;
}

/**
 * Turns a notification DTO into plain text and a safe internal link (if the
 * web client has a route for that target). Never builds HTML or external URLs.
 */
export function presentNotification(notification: NotificationResponse): NotificationPresentation {
  const actor = actorLabel(notification);
  const community = communityLabel(notification);
  const postTitle = metaField(notification, 'post_title');
  const excerpt = metaField(notification, 'excerpt');
  const postId = safeId(notification.metadata?.['post_id']);
  const subjectId = safeId(notification.subject_id);

  switch (notification.type) {
    case 'post_comment':
      return {
        summary: `${actor} commented on your post${postTitle ? `: ${postTitle}` : ''}`,
        detail: excerpt,
        note: null,
        link: commentLink(postId, subjectId),
      };
    case 'comment_reply':
      return {
        summary: `${actor} replied to your comment${postTitle ? ` on ${postTitle}` : ''}`,
        detail: excerpt,
        note: null,
        link: commentLink(postId, subjectId),
      };
    case 'community_post':
      return {
        summary: `${actor} posted in ${community}${postTitle ? `: ${postTitle}` : ''}`,
        detail: excerpt,
        note: null,
        link: postLink(subjectId),
      };
    case 'mention': {
      const isComment = notification.subject_type === 'comment';
      return {
        summary: `${actor} mentioned you in a ${isComment ? 'comment' : 'post'}${postTitle ? ` on ${postTitle}` : ''}`,
        detail: excerpt,
        note: null,
        link: isComment ? commentLink(postId, subjectId) : postLink(subjectId),
      };
    }
    case 'report_resolved': {
      const status = metaField(notification, 'status');
      const outcome =
        status === 'resolved' ? 'resolved' : status === 'rejected' ? 'rejected' : 'reviewed';
      return {
        summary: `Your report was ${outcome}.`,
        detail: null,
        note: null,
        link: null,
      };
    }
    case 'restriction_applied': {
      const kind = metaField(notification, 'restriction_type');
      const action = kind === 'ban' ? 'banned' : kind === 'suspension' ? 'suspended' : 'restricted';
      const expiresAt = metaField(notification, 'expires_at');
      return {
        summary: `Your account was ${action}.`,
        detail: expiresAt ? `Until ${expiresAt}` : null,
        note: null,
        link: { label: 'View restriction', commands: ['/account/restricted'] },
      };
    }
    case 'restriction_lifted': {
      const kind = metaField(notification, 'restriction_type');
      const noun =
        kind === 'ban'
          ? 'Your ban'
          : kind === 'suspension'
            ? 'Your suspension'
            : 'Your account restriction';
      return {
        summary: `${noun} was lifted.`,
        detail: null,
        note: null,
        link: null,
      };
    }
    case 'content_removed': {
      const target = notification.subject_type === 'comment' ? 'comment' : 'post';
      const reasonTitle = metaField(notification, 'removal_reason_title');
      const reasonMessage = metaField(notification, 'removal_reason_message');
      return {
        summary: `Your ${target} was removed in ${community}.`,
        detail: postTitle ?? excerpt,
        note: joinParts([reasonTitle, reasonMessage]),
        link: null,
      };
    }
    case 'community_ownership_transferred':
      return {
        summary: `${actor} transferred ownership of ${community} to you.`,
        detail: null,
        note: null,
        link: null,
      };
    case 'community_moderator_left':
      return {
        summary: `${actor} stepped down as a moderator of ${community}.`,
        detail: null,
        note: null,
        link: null,
      };
    case 'community_ownership_assigned':
      return {
        summary: `You were made the owner of ${community}.`,
        detail: null,
        note: null,
        link: null,
      };
    case 'community_ownership_revoked':
      return {
        summary: `You are no longer the owner of ${community}.`,
        detail: null,
        note: null,
        link: null,
      };
    case 'community_moderator_assigned':
      return {
        summary: `You were made a moderator of ${community}.`,
        detail: null,
        note: null,
        link: null,
      };
    case 'modmail_message': {
      const sender = metaField(notification, 'sender');
      const fromUsername = metaField(notification, 'from_username');
      const threadSubject = metaField(notification, 'thread_subject');
      const summary =
        sender === 'moderators'
          ? `Moderators of ${community} sent a message${threadSubject ? `: ${threadSubject}` : ''}`
          : `${fromUsername ? `@${fromUsername}` : 'A member'} sent a modmail message in ${community}${threadSubject ? `: ${threadSubject}` : ''}`;
      return {
        summary,
        detail: excerpt,
        note: null,
        link: null,
      };
    }
    case 'new_follower':
      return {
        summary: `${actor} started following you.`,
        detail: null,
        note: null,
        link: null,
      };
    case 'appeal_decided': {
      const status = metaField(notification, 'status');
      const outcome =
        status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'decided';
      return {
        summary: `Your appeal was ${outcome}.`,
        detail: null,
        note: metaField(notification, 'decision_note'),
        link: null,
      };
    }
  }
}

export function formatUnreadCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}
