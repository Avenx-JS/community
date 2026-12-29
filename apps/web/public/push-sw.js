// Service worker for opt-in Web Push notifications (src/app/core/notifications/web-push.service.ts).
// Registered only after the user enables browser notifications.

const IDENTIFIER_PATTERN = /^[A-Za-z0-9_-]{1,36}$/;

function safeId(value) {
  return typeof value === 'string' && IDENTIFIER_PATTERN.test(value) ? value : null;
}

function safeRelativeUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
    return '/notifications';
  }
  return value;
}

function notificationTarget(notification) {
  const metadata =
    notification && typeof notification.metadata === 'object' && notification.metadata !== null
      ? notification.metadata
      : {};
  const postId = safeId(metadata.post_id);
  const subjectId = safeId(notification?.subject_id);

  switch (notification?.type) {
    case 'post_comment':
    case 'comment_reply':
      if (postId) {
        return subjectId ? `/posts/${postId}#comment-${subjectId}` : `/posts/${postId}`;
      }
      return '/notifications';
    case 'community_post':
      return subjectId ? `/posts/${subjectId}` : '/notifications';
    case 'mention':
      if (notification.subject_type === 'comment' && postId) {
        return subjectId ? `/posts/${postId}#comment-${subjectId}` : `/posts/${postId}`;
      }
      return subjectId ? `/posts/${subjectId}` : '/notifications';
    case 'restriction_applied':
      return '/account/restricted';
    default:
      return '/notifications';
  }
}

function notificationText(notification) {
  const actor =
    typeof notification?.actor_username === 'string' && notification.actor_username
      ? `@${notification.actor_username}`
      : 'Someone';
  const metadata =
    notification && typeof notification.metadata === 'object' && notification.metadata !== null
      ? notification.metadata
      : {};
  const postTitle = typeof metadata.post_title === 'string' ? metadata.post_title : '';
  const excerpt = typeof metadata.excerpt === 'string' ? metadata.excerpt : '';
  const community =
    typeof notification?.community_name === 'string' && notification.community_name
      ? `c/${notification.community_name}`
      : 'a community';

  switch (notification?.type) {
    case 'post_comment':
      return { title: `${actor} commented on your post`, body: excerpt || postTitle };
    case 'comment_reply':
      return { title: `${actor} replied to your comment`, body: excerpt || postTitle };
    case 'community_post':
      return { title: `${actor} posted in ${community}`, body: postTitle || excerpt };
    case 'mention':
      return { title: `${actor} mentioned you`, body: excerpt || postTitle };
    case 'new_follower':
      return { title: `${actor} started following you`, body: '' };
    case 'content_removed':
      return { title: `Your content was removed in ${community}`, body: postTitle || excerpt };
    case 'restriction_applied':
      return { title: 'Your account was restricted', body: 'Open Avenx.js Community for details.' };
    case 'restriction_lifted':
      return { title: 'Your account restriction was lifted', body: '' };
    case 'report_resolved':
      return { title: 'Your report was reviewed', body: '' };
    case 'appeal_decided':
      return { title: 'Your appeal was decided', body: '' };
    case 'modmail_message':
      return { title: `New modmail message in ${community}`, body: excerpt };
    default:
      return { title: 'New notification', body: postTitle || excerpt };
  }
}

self.addEventListener('push', (event) => {
  let payload = null;
  try {
    payload = event.data ? event.data.json() : null;
  } catch {
    return;
  }
  const notification = payload?.notification;
  if (!notification || typeof notification !== 'object') {
    return;
  }
  const { title, body } = notificationText(notification);
  const url = notificationTarget(notification);
  const tag = typeof notification.id === 'string' ? notification.id : undefined;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: '/favicon.svg',
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = safeRelativeUrl(event.notification.data?.url);

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client && new URL(client.url).origin === self.location.origin) {
          return client.navigate(targetUrl).then((navigated) => (navigated ?? client).focus());
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
