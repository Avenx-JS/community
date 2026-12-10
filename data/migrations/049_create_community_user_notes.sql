-- Creates community_user_notes for moderator-only notes on community members
-- (GET/POST /communities/:name/users/:username/notes, DELETE .../:id).
-- Notes are scoped to one community, never visible to the subject user, and
-- never included in GET /users/me/export (moderator records about the user,
-- not user-authored data).
-- author_id is ON DELETE SET NULL so notes survive moderator account deletion.
-- community_id and user_id are ON DELETE CASCADE so notes are removed with the
-- community or the subject user's account.
-- Also extends community_moderation_actions.action with user_note_added and
-- user_note_deleted.
--
-- Not safely re-runnable after partial application: CREATE TABLE fails if the
-- table exists. After a failure, inspect in statement order and complete the
-- rest manually before recording this version:
--   1. SHOW CREATE TABLE community_user_notes.
--   2. SHOW CREATE TABLE community_moderation_actions: user_note_added and
--      user_note_deleted in action.
CREATE TABLE community_user_notes (
    id VARCHAR(36) PRIMARY KEY,
    community_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    author_id VARCHAR(36) NULL,
    body TEXT NOT NULL,
    label ENUM('note', 'warning', 'spam', 'abuse', 'good_contributor') NOT NULL DEFAULT 'note',
    context_type ENUM('post', 'comment', 'modmail') NULL,
    context_id VARCHAR(36) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,
    CONSTRAINT chk_community_user_notes_context CHECK (
        (context_type IS NULL AND context_id IS NULL)
        OR (context_type IS NOT NULL AND context_id IS NOT NULL)
    ),
    INDEX idx_community_user_notes_user (community_id, user_id, created_at, id),
    INDEX idx_community_user_notes_author (author_id),
    CONSTRAINT fk_community_user_notes_community
        FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
    CONSTRAINT fk_community_user_notes_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_community_user_notes_author
        FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
);

ALTER TABLE community_moderation_actions
  MODIFY COLUMN action ENUM(
    'post_locked',
    'post_unlocked',
    'post_removed',
    'post_restored',
    'post_pinned',
    'post_unpinned',
    'comment_locked',
    'comment_unlocked',
    'comment_removed',
    'comment_restored',
    'member_banned',
    'member_unbanned',
    'member_removed',
    'moderator_added',
    'moderator_removed',
    'rules_published',
    'community_updated',
    'community_deleted',
    'report_approved',
    'report_removed',
    'moderator_invited',
    'moderator_invite_revoked',
    'moderator_invite_declined',
    'join_request_approved',
    'join_request_denied',
    'ownership_transferred',
    'moderator_left',
    'admin_owner_changed',
    'admin_moderator_added',
    'admin_moderator_removed',
    'user_note_added',
    'user_note_deleted'
  ) NOT NULL;

