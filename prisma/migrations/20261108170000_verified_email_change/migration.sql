CREATE TABLE "email_change_challenges" (
    "id" UUID NOT NULL,
    "user_account_id" UUID NOT NULL,
    "new_email" TEXT NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_change_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "email_change_challenges_user_account_id_fkey"
        FOREIGN KEY ("user_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT "email_change_challenges_email_normalized_check"
        CHECK ("new_email" = lower(btrim("new_email"))),
    CONSTRAINT "email_change_challenges_expiry_check"
        CHECK ("expires_at" > "created_at")
);

CREATE UNIQUE INDEX "email_change_challenges_token_hash_key"
    ON "email_change_challenges"("token_hash");
CREATE INDEX "email_change_challenges_account_expiry_idx"
    ON "email_change_challenges"("user_account_id", "expires_at");
CREATE INDEX "email_change_challenges_expiry_idx"
    ON "email_change_challenges"("expires_at");
CREATE UNIQUE INDEX "email_change_challenges_one_pending_per_account_key"
    ON "email_change_challenges"("user_account_id")
    WHERE "consumed_at" IS NULL;
