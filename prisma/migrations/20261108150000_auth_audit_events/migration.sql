CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "organization_id" UUID,
    "actor_account_id" UUID,
    "event_type" VARCHAR(100) NOT NULL,
    "target_type" VARCHAR(100),
    "target_id" TEXT,
    "correlation_id" UUID,
    "metadata" JSONB,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "audit_events_tenant_id_fkey"
        FOREIGN KEY ("tenant_id")
        REFERENCES "tenants"("id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT "audit_events_organization_id_fkey"
        FOREIGN KEY ("organization_id")
        REFERENCES "organizations"("id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT "audit_events_actor_account_id_fkey"
        FOREIGN KEY ("actor_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE SET NULL
        ON UPDATE CASCADE,
    CONSTRAINT "audit_events_event_type_check"
        CHECK ("event_type" ~ '^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*)+$'),
    CONSTRAINT "audit_events_target_pair_check"
        CHECK (("target_type" IS NULL) = ("target_id" IS NULL))
);

CREATE INDEX "audit_events_actor_occurred_idx"
    ON "audit_events"("actor_account_id", "occurred_at");
CREATE INDEX "audit_events_tenant_occurred_idx"
    ON "audit_events"("tenant_id", "occurred_at");
CREATE INDEX "audit_events_organization_occurred_idx"
    ON "audit_events"("organization_id", "occurred_at");
CREATE INDEX "audit_events_target_occurred_idx"
    ON "audit_events"("target_type", "target_id", "occurred_at");
CREATE INDEX "audit_events_occurred_idx"
    ON "audit_events"("occurred_at");

GRANT SELECT, INSERT ON TABLE "audit_events" TO church_erp_app;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_events" FROM church_erp_app;
