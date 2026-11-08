CREATE TYPE "OrganizationRole" AS ENUM (
    'ORGANIZATION_ADMINISTRATOR',
    'PASTOR_CHURCH_LEADER',
    'MEMBERSHIP_SECRETARY',
    'TREASURER',
    'FINANCE_APPROVER',
    'MINISTRY_LEADER',
    'COMMUNICATIONS_OFFICER',
    'READ_ONLY_AUDITOR',
    'MEMBER'
);

CREATE TABLE "organization_assignments" (
    "id" UUID NOT NULL,
    "user_account_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "role" "OrganizationRole" NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "organization_assignments_user_account_id_fkey"
        FOREIGN KEY ("user_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT "organization_assignments_organization_tenant_fkey"
        FOREIGN KEY ("organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "organization_assignments_account_organization_key"
    ON "organization_assignments"("user_account_id", "organization_id");
CREATE INDEX "organization_assignments_tenant_org_revoked_idx"
    ON "organization_assignments"("tenant_id", "organization_id", "revoked_at");

ALTER TABLE "organization_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_assignments" FORCE ROW LEVEL SECURITY;

CREATE POLICY "organization_assignments_user_scope"
    ON "organization_assignments"
    FOR ALL TO church_erp_app
    USING (
        "user_account_id" =
        NULLIF(current_setting('app.user_account_id', true), '')::uuid
    )
    WITH CHECK (
        "user_account_id" =
        NULLIF(current_setting('app.user_account_id', true), '')::uuid
    );

CREATE POLICY "organization_assignments_operator_bootstrap"
    ON "organization_assignments"
    FOR ALL TO church_erp_migrator
    USING (current_setting('app.assignment_admin', true) = 'true')
    WITH CHECK (current_setting('app.assignment_admin', true) = 'true');

CREATE POLICY "tenants_operator_bootstrap"
    ON "tenants"
    FOR ALL TO church_erp_migrator
    USING (current_setting('app.assignment_admin', true) = 'true')
    WITH CHECK (current_setting('app.assignment_admin', true) = 'true');

CREATE POLICY "organizations_operator_bootstrap"
    ON "organizations"
    FOR ALL TO church_erp_migrator
    USING (current_setting('app.assignment_admin', true) = 'true')
    WITH CHECK (current_setting('app.assignment_admin', true) = 'true');

REVOKE INSERT, UPDATE, DELETE ON TABLE "organization_assignments"
    FROM church_erp_app;
GRANT SELECT ON TABLE "organization_assignments" TO church_erp_app;
