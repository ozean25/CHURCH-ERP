-- CreateTable
CREATE TABLE "email_verification_challenges" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verification_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "email_verification_challenges_email_normalized_check"
        CHECK ("email" = lower(btrim("email"))),
    CONSTRAINT "email_verification_challenges_expiry_check"
        CHECK ("expires_at" > "created_at")
);

-- CreateTable
CREATE TABLE "auth_rate_limit_buckets" (
    "key" CHAR(64) NOT NULL,
    "window_started_at" TIMESTAMPTZ(6) NOT NULL,
    "request_count" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "auth_rate_limit_buckets_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "auth_rate_limit_buckets_count_positive_check"
        CHECK ("request_count" > 0),
    CONSTRAINT "auth_rate_limit_buckets_expiry_check"
        CHECK ("expires_at" > "window_started_at")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_verification_challenges_token_hash_key"
    ON "email_verification_challenges"("token_hash");

-- CreateIndex
CREATE INDEX "email_verification_challenges_email_expiry_idx"
    ON "email_verification_challenges"("email", "expires_at");

-- CreateIndex
CREATE INDEX "email_verification_challenges_expiry_idx"
    ON "email_verification_challenges"("expires_at");

-- CreateIndex
CREATE INDEX "auth_rate_limit_buckets_expiry_idx"
    ON "auth_rate_limit_buckets"("expires_at");
