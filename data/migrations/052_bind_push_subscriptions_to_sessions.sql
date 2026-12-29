-- push_subscriptions.session_id: the auth_sessions.session_id a browser last
-- registered its subscription with. The push dispatcher only pushes while that
-- session is live, so a browser gets no more notifications once its session
-- has expired or was ended elsewhere, even if the site is not opened there.
-- The row is kept: the browser resumes it when the account signs in again.
-- No foreign key, like auth_refresh_tokens.session_id: a session also ends by
-- expiring, which deletes no row.
-- Subscriptions from before this migration have no session (NULL) and are
-- paused until their browser registers them again, which the web client does
-- when it is next opened: which session they belong to is not known, and it
-- may have ended.
--
-- Not safely re-runnable after partial application: ADD COLUMN fails if the
-- column exists. After a failure, check SHOW CREATE TABLE push_subscriptions
-- for session_id before recording this version.
ALTER TABLE push_subscriptions
  ADD COLUMN session_id VARCHAR(36) NULL DEFAULT NULL;
