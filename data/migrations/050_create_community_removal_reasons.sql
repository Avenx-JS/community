-- Creates community_removal_reasons for predefined, community-scoped removal
-- templates (GET/POST /communities/:name/removal-reasons, PATCH/DELETE .../:id,
-- PUT .../order). Soft-deleted via deleted_at so historical removals keep their
-- reference.
-- Adds removal_reason_id (ON DELETE SET NULL) to posts and comments so
-- moderators and tooling can see which predefined reason was applied.
-- Extends community_moderation_actions with removal_reason_* actions and
-- target_type 'removal_reason'.
--
-- Not safely re-runnable after partial application: CREATE TABLE and ADD COLUMN
-- fail if already applied. After a failure, inspect in statement order:
--   1. SHOW CREATE TABLE community_removal_reasons.
--   2. SHOW CREATE TABLE posts: removal_reason_id and fk_posts_removal_reason.
--   3. SHOW CREATE TABLE comments: removal_reason_id and fk_comments_removal_reason.
--   4. SHOW CREATE TABLE community_moderation_actions: removal_reason_* actions
--      and target_type 'removal_reason'.
CREATE TABLE community_removal_reasons (
    id VARCHAR(36) PRIMARY KEY,
    community_id VARCHAR(36) NOT NULL,
    title VARCHAR(100) NOT NULL,
    message TEXT NOT NULL,
    rule_index INT NULL,
    position INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,
    INDEX idx_community_removal_reasons_community (community_id, deleted_at, position, created_at, id),
    CONSTRAINT fk_community_removal_reasons_community
        FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
);

ALTER TABLE posts
  ADD COLUMN removal_reason_id VARCHAR(36) NULL,
  ADD INDEX idx_posts_removal_reason (removal_reason_id),
  ADD CONSTRAINT fk_posts_removal_reason
      FOREIGN KEY (removal_reason_id) REFERENCES community_removal_reasons(id) ON DELETE SET NULL;

ALTER TABLE comments
  ADD COLUMN removal_reason_id VARCHAR(36) NULL,
  ADD INDEX idx_comments_removal_reason (removal_reason_id),
  ADD CONSTRAINT fk_comments_removal_reason
      FOREIGN KEY (removal_reason_id) REFERENCES community_removal_reasons(id) ON DELETE SET NULL;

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
    'user_note_deleted',
    'removal_reason_created',
    'removal_reason_updated',
    'removal_reason_deleted',
    'removal_reasons_reordered'
  ) NOT NULL,
  MODIFY COLUMN target_type ENUM(
    'post',
    'comment',
    'user',
    'rule_document',
    'community',
    'removal_reason'
  ) NOT NULL;

