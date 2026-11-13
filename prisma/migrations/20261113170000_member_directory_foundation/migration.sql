CREATE TYPE "MembershipStatus" AS ENUM (
    'PENDING_VERIFICATION',
    'ACTIVE',
    'TRANSFER_PENDING',
    'TRANSFERRED',
    'INACTIVE',
    'TERMINATED',
    'REJECTED'
);

CREATE TABLE "people" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "given_name" TEXT NOT NULL,
    "middle_name" TEXT,
    "family_name" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "people_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "people_id_tenant_id_key" UNIQUE ("id", "tenant_id"),
    CONSTRAINT "people_tenant_id_fkey"
        FOREIGN KEY ("tenant_id")
        REFERENCES "tenants"("id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

CREATE TABLE "account_person_links" (
    "id" UUID NOT NULL,
    "user_account_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_person_links_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "account_person_links_user_account_id_key" UNIQUE ("user_account_id"),
    CONSTRAINT "account_person_links_person_id_key" UNIQUE ("person_id"),
    CONSTRAINT "account_person_links_person_tenant_key"
        UNIQUE ("person_id", "tenant_id"),
    CONSTRAINT "account_person_links_user_account_id_fkey"
        FOREIGN KEY ("user_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT "account_person_links_person_tenant_fkey"
        FOREIGN KEY ("person_id", "tenant_id")
        REFERENCES "people"("id", "tenant_id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "membership_number" TEXT,
    "status" "MembershipStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "joined_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "memberships_id_tenant_id_key" UNIQUE ("id", "tenant_id"),
    CONSTRAINT "memberships_tenant_id_fkey"
        FOREIGN KEY ("tenant_id")
        REFERENCES "tenants"("id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT "memberships_organization_tenant_fkey"
        FOREIGN KEY ("organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT "memberships_person_tenant_fkey"
        FOREIGN KEY ("person_id", "tenant_id")
        REFERENCES "people"("id", "tenant_id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

CREATE INDEX "people_tenant_name_idx"
    ON "people"("tenant_id", "family_name", "given_name", "id");
CREATE INDEX "account_person_links_tenant_idx"
    ON "account_person_links"("tenant_id");
CREATE INDEX "memberships_tenant_org_status_idx"
    ON "memberships"("tenant_id", "organization_id", "status");
CREATE INDEX "memberships_org_number_idx"
    ON "memberships"("tenant_id", "organization_id", "membership_number");
CREATE INDEX "memberships_org_person_idx"
    ON "memberships"("tenant_id", "organization_id", "person_id");

ALTER TABLE "people" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "people" FORCE ROW LEVEL SECURITY;
CREATE POLICY "people_member_read_scope"
    ON "people"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND EXISTS (
            SELECT 1
            FROM "memberships"
            WHERE "memberships"."person_id" = "people"."id"
              AND "memberships"."tenant_id" = "people"."tenant_id"
              AND "memberships"."organization_id" =
                  NULLIF(current_setting('app.organization_id', true), '')::uuid
        )
    );
CREATE POLICY "people_operator_provisioning"
    ON "people"
    FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

ALTER TABLE "account_person_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "account_person_links" FORCE ROW LEVEL SECURITY;
CREATE POLICY "account_person_links_own_read"
    ON "account_person_links"
    FOR SELECT TO church_erp_app
    USING (
        "user_account_id" =
        NULLIF(current_setting('app.user_account_id', true), '')::uuid
    );
CREATE POLICY "account_person_links_operator_provisioning"
    ON "account_person_links"
    FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

ALTER TABLE "memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "memberships" FORCE ROW LEVEL SECURITY;
CREATE POLICY "memberships_member_read_scope"
    ON "memberships"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
    );
CREATE POLICY "memberships_operator_provisioning"
    ON "memberships"
    FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

GRANT SELECT ON TABLE "people", "account_person_links", "memberships"
    TO church_erp_app;
REVOKE INSERT, UPDATE, DELETE ON TABLE "people", "account_person_links", "memberships"
    FROM church_erp_app;
