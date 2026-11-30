-- Each registration request carries the password it was made with (argon2id
-- hash). Verifying a link activates that request's password, so registering
-- again before verifying replaces the password instead of silently keeping
-- the first one. Nullable: links issued before this migration keep the
-- account's existing password.
ALTER TABLE "email_verification_challenges"
    ADD COLUMN "password_hash" TEXT;
