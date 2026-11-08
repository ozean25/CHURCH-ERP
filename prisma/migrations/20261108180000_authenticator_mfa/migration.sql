ALTER TABLE "user_accounts"
    ADD COLUMN "credential_version" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "user_accounts"
    ADD CONSTRAINT "user_accounts_credential_version_check"
        CHECK ("credential_version" >= 0);

CREATE TABLE "mfa_credentials" (
    "id" UUID NOT NULL,
    "user_account_id" UUID NOT NULL,
    "encrypted_secret" TEXT NOT NULL,
    "enabled_at" TIMESTAMPTZ(6),
    "last_accepted_totp_step" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mfa_credentials_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "mfa_credentials_user_account_id_fkey"
        FOREIGN KEY ("user_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT "mfa_credentials_totp_step_check"
        CHECK ("last_accepted_totp_step" IS NULL OR "last_accepted_totp_step" >= 0)
);

CREATE UNIQUE INDEX "mfa_credentials_user_account_id_key"
    ON "mfa_credentials"("user_account_id");

CREATE TABLE "mfa_recovery_codes" (
    "id" UUID NOT NULL,
    "user_account_id" UUID NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mfa_recovery_codes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "mfa_recovery_codes_user_account_id_fkey"
        FOREIGN KEY ("user_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT "mfa_recovery_codes_hash_check"
        CHECK ("code_hash" ~ '^[a-f0-9]{64}$')
);

CREATE UNIQUE INDEX "mfa_recovery_codes_code_hash_key"
    ON "mfa_recovery_codes"("code_hash");
CREATE INDEX "mfa_recovery_codes_account_consumed_idx"
    ON "mfa_recovery_codes"("user_account_id", "consumed_at");

CREATE TABLE "mfa_login_challenges" (
    "id" UUID NOT NULL,
    "user_account_id" UUID NOT NULL,
    "credential_version" INTEGER NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mfa_login_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "mfa_login_challenges_user_account_id_fkey"
        FOREIGN KEY ("user_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT "mfa_login_challenges_credential_version_check"
        CHECK ("credential_version" >= 0),
    CONSTRAINT "mfa_login_challenges_token_hash_check"
        CHECK ("token_hash" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "mfa_login_challenges_expiry_check"
        CHECK ("expires_at" > "created_at")
);

CREATE UNIQUE INDEX "mfa_login_challenges_token_hash_key"
    ON "mfa_login_challenges"("token_hash");
CREATE INDEX "mfa_login_challenges_account_expiry_idx"
    ON "mfa_login_challenges"("user_account_id", "expires_at");
CREATE INDEX "mfa_login_challenges_expiry_idx"
    ON "mfa_login_challenges"("expires_at");
