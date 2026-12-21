-- Creates auth_app_codes, for signing a native app (the Avenx VS Code
-- extension) in through the browser: POST /auth/app-authorizations issues a
-- code to a signed-in account, POST /auth/app-token exchanges it for a session.
-- Only the SHA-256 hash of a code is stored, like auth_refresh_tokens and
-- password_reset_tokens: reading this table must not yield a usable code.
-- code_challenge is the PKCE S256 challenge (RFC 7636): the code alone is
-- worthless without the verifier, which never leaves the app that asked.
-- client_id and redirect_uri bind the code to the app it was issued for.
-- used_at makes a code single-use; the row is kept so a reuse can be told
-- apart from an unknown code internally.
-- idx_auth_app_codes_user_id serves account deletion, which removes these rows
-- itself because it anonymises the users row rather than deleting it.
--
-- Not safely re-runnable after partial application: CREATE TABLE fails if the
-- table exists. After a failure, check SHOW CREATE TABLE auth_app_codes for the
-- primary key, both indexes and the foreign key before recording this version.
CREATE TABLE auth_app_codes (
    code_hash CHAR(64) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    client_id VARCHAR(64) NOT NULL,
    redirect_uri VARCHAR(255) NOT NULL,
    code_challenge CHAR(43) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_auth_app_codes_user_id (user_id),
    INDEX idx_auth_app_codes_expires_at (expires_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
