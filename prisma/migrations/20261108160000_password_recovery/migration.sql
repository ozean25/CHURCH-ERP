CREATE TABLE "password_recovery_challenges" (
    "id" UUID NOT NULL,
    "user_account_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_recovery_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "password_recovery_challenges_user_account_id_fkey"
        FOREIGN KEY ("user_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT "password_recovery_challenges_expiry_check"
        CHECK ("expires_at" > "created_at")
);

CREATE UNIQUE INDEX "password_recovery_challenges_token_hash_key"
    ON "password_recovery_challenges"("token_hash");
CREATE INDEX "password_recovery_challenges_account_expiry_idx"
    ON "password_recovery_challenges"("user_account_id", "expires_at");
CREATE INDEX "password_recovery_challenges_expiry_idx"
    ON "password_recovery_challenges"("expires_at");
