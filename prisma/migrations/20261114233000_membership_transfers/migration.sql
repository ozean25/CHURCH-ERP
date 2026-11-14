CREATE TYPE "MembershipTransferStatus" AS ENUM (
    'PENDING_SOURCE_APPROVAL',
    'PENDING_RECEIVING_APPROVAL',
    'COMPLETED',
    'REJECTED'
);

CREATE TYPE "TransferApprovalStage" AS ENUM (
    'SOURCE_RELEASE',
    'RECEIVING_ACCEPTANCE'
);

CREATE TYPE "TransferApprovalDecision" AS ENUM (
    'APPROVED',
    'REJECTED'
);

ALTER TABLE "memberships"
    ADD CONSTRAINT "memberships_id_org_tenant_key"
    UNIQUE ("id", "organization_id", "tenant_id");

CREATE UNIQUE INDEX "memberships_one_active_per_person_tenant_idx"
    ON "memberships"("tenant_id", "person_id")
    WHERE "status" = 'ACTIVE';

CREATE TABLE "membership_transfers" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "source_organization_id" UUID NOT NULL,
    "target_organization_id" UUID NOT NULL,
    "initiated_by_account_id" UUID NOT NULL,
    "member_account_id" UUID,
    "member_authorization_confirmed_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "MembershipTransferStatus" NOT NULL DEFAULT 'PENDING_SOURCE_APPROVAL',
    "initiated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "membership_transfers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "membership_transfers_source_target_check"
        CHECK ("source_organization_id" <> "target_organization_id"),
    CONSTRAINT "membership_transfers_tenant_id_fkey"
        FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "membership_transfers_membership_source_fkey"
        FOREIGN KEY ("membership_id", "source_organization_id", "tenant_id")
        REFERENCES "memberships"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "membership_transfers_source_organization_fkey"
        FOREIGN KEY ("source_organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "membership_transfers_target_organization_fkey"
        FOREIGN KEY ("target_organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "membership_transfers_initiator_fkey"
        FOREIGN KEY ("initiated_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "membership_transfers_member_account_fkey"
        FOREIGN KEY ("member_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "membership_transfers_id_tenant_id_key"
        UNIQUE ("id", "tenant_id")
);

CREATE TABLE "transfer_approvals" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "approver_account_id" UUID NOT NULL,
    "stage" "TransferApprovalStage" NOT NULL,
    "decision" "TransferApprovalDecision" NOT NULL,
    "decided_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "transfer_approvals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "transfer_approvals_tenant_id_fkey"
        FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "transfer_approvals_transfer_fkey"
        FOREIGN KEY ("transfer_id", "tenant_id")
        REFERENCES "membership_transfers"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "transfer_approvals_organization_fkey"
        FOREIGN KEY ("organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "transfer_approvals_approver_fkey"
        FOREIGN KEY ("approver_account_id") REFERENCES "user_accounts"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "transfer_approvals_transfer_stage_key"
        UNIQUE ("transfer_id", "stage")
);

CREATE INDEX "membership_transfers_source_queue_idx"
    ON "membership_transfers"("tenant_id", "source_organization_id", "status", "initiated_at");
CREATE INDEX "membership_transfers_target_queue_idx"
    ON "membership_transfers"("tenant_id", "target_organization_id", "status", "initiated_at");
CREATE INDEX "membership_transfers_member_idx"
    ON "membership_transfers"("member_account_id", "initiated_at");
CREATE INDEX "membership_transfers_initiator_idx"
    ON "membership_transfers"("initiated_by_account_id", "initiated_at");
CREATE UNIQUE INDEX "membership_transfers_one_open_per_membership_idx"
    ON "membership_transfers"("membership_id")
    WHERE "status" IN ('PENDING_SOURCE_APPROVAL', 'PENDING_RECEIVING_APPROVAL');
CREATE INDEX "transfer_approvals_org_decided_idx"
    ON "transfer_approvals"("tenant_id", "organization_id", "decided_at");

ALTER TABLE "membership_transfers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "membership_transfers" FORCE ROW LEVEL SECURITY;
ALTER TABLE "transfer_approvals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transfer_approvals" FORCE ROW LEVEL SECURITY;

CREATE POLICY "membership_transfers_scoped_read"
    ON "membership_transfers"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND (
            "member_account_id" =
                NULLIF(current_setting('app.user_account_id', true), '')::uuid
            OR "initiated_by_account_id" =
                NULLIF(current_setting('app.user_account_id', true), '')::uuid
            OR EXISTS (
                SELECT 1
                FROM "organization_assignments"
                WHERE "organization_assignments"."user_account_id" =
                        NULLIF(current_setting('app.user_account_id', true), '')::uuid
                  AND "organization_assignments"."tenant_id" = "membership_transfers"."tenant_id"
                  AND "organization_assignments"."organization_id" IN (
                      "membership_transfers"."source_organization_id",
                      "membership_transfers"."target_organization_id"
                  )
                  AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
                  AND "organization_assignments"."revoked_at" IS NULL
            )
        )
    );

CREATE POLICY "membership_transfers_self_or_secretary_insert"
    ON "membership_transfers"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "source_organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "initiated_by_account_id" =
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "status" = 'PENDING_SOURCE_APPROVAL'
        AND "resolved_at" IS NULL
        AND EXISTS (
            SELECT 1
            FROM "memberships"
            JOIN "organizations" AS target
              ON target."id" = "membership_transfers"."target_organization_id"
             AND target."tenant_id" = "membership_transfers"."tenant_id"
            JOIN "tenants"
              ON "tenants"."id" = target."tenant_id"
            WHERE "memberships"."id" = "membership_transfers"."membership_id"
              AND "memberships"."tenant_id" = "membership_transfers"."tenant_id"
              AND "memberships"."organization_id" = "membership_transfers"."source_organization_id"
              AND "memberships"."status" = 'ACTIVE'
              AND target."status" = 'ACTIVE'
              AND "tenants"."status" = 'ACTIVE'
        )
        AND (
            (
                "member_account_id" =
                    NULLIF(current_setting('app.user_account_id', true), '')::uuid
                AND "member_authorization_confirmed_at" IS NOT NULL
                AND EXISTS (
                    SELECT 1
                    FROM "account_person_links"
                    JOIN "memberships"
                      ON "memberships"."person_id" = "account_person_links"."person_id"
                     AND "memberships"."tenant_id" = "account_person_links"."tenant_id"
                    WHERE "account_person_links"."user_account_id" =
                            NULLIF(current_setting('app.user_account_id', true), '')::uuid
                      AND "account_person_links"."tenant_id" = "membership_transfers"."tenant_id"
                      AND "memberships"."id" = "membership_transfers"."membership_id"
                      AND "memberships"."organization_id" = "membership_transfers"."source_organization_id"
                      AND "memberships"."status" = 'ACTIVE'
                )
            )
            OR (
                "member_authorization_confirmed_at" IS NOT NULL
                AND EXISTS (
                    SELECT 1
                    FROM "organization_assignments"
                    WHERE "organization_assignments"."user_account_id" =
                            NULLIF(current_setting('app.user_account_id', true), '')::uuid
                      AND "organization_assignments"."tenant_id" = "membership_transfers"."tenant_id"
                      AND "organization_assignments"."organization_id" =
                            "membership_transfers"."source_organization_id"
                      AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
                      AND "organization_assignments"."revoked_at" IS NULL
                )
                AND (
                    "member_account_id" IS NULL
                    OR EXISTS (
                        SELECT 1
                        FROM "account_person_links"
                        JOIN "memberships" AS source_membership
                          ON source_membership."person_id" =
                                "account_person_links"."person_id"
                         AND source_membership."tenant_id" =
                                "account_person_links"."tenant_id"
                        WHERE "account_person_links"."user_account_id" =
                                "membership_transfers"."member_account_id"
                          AND "account_person_links"."tenant_id" =
                                "membership_transfers"."tenant_id"
                          AND source_membership."id" =
                                "membership_transfers"."membership_id"
                          AND source_membership."organization_id" =
                                "membership_transfers"."source_organization_id"
                          AND source_membership."status" = 'ACTIVE'
                    )
                )
            )
        )
    );

CREATE POLICY "membership_transfers_secretary_review_update"
    ON "membership_transfers"
    FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "initiated_by_account_id" <>
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND current_setting('app.membership_transfer_action', true) = 'true'
        AND (
            (
                "source_organization_id" =
                    NULLIF(current_setting('app.organization_id', true), '')::uuid
                AND "status" = 'PENDING_SOURCE_APPROVAL'
                AND EXISTS (
                    SELECT 1 FROM "organization_assignments"
                    WHERE "organization_assignments"."user_account_id" =
                            NULLIF(current_setting('app.user_account_id', true), '')::uuid
                      AND "organization_assignments"."tenant_id" = "membership_transfers"."tenant_id"
                      AND "organization_assignments"."organization_id" = "membership_transfers"."source_organization_id"
                      AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
                      AND "organization_assignments"."revoked_at" IS NULL
                )
            )
            OR (
                "target_organization_id" =
                    NULLIF(current_setting('app.organization_id', true), '')::uuid
                AND "status" = 'PENDING_RECEIVING_APPROVAL'
                AND EXISTS (
                    SELECT 1 FROM "organization_assignments"
                    WHERE "organization_assignments"."user_account_id" =
                            NULLIF(current_setting('app.user_account_id', true), '')::uuid
                      AND "organization_assignments"."tenant_id" = "membership_transfers"."tenant_id"
                      AND "organization_assignments"."organization_id" = "membership_transfers"."target_organization_id"
                      AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
                      AND "organization_assignments"."revoked_at" IS NULL
                )
            )
        )
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "initiated_by_account_id" <>
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND current_setting('app.membership_transfer_action', true) = 'true'
        AND (
            (
                "source_organization_id" =
                    NULLIF(current_setting('app.organization_id', true), '')::uuid
                AND "status" IN ('PENDING_RECEIVING_APPROVAL', 'REJECTED')
                AND EXISTS (
                    SELECT 1 FROM "organization_assignments"
                    WHERE "organization_assignments"."user_account_id" =
                            NULLIF(current_setting('app.user_account_id', true), '')::uuid
                      AND "organization_assignments"."tenant_id" = "membership_transfers"."tenant_id"
                      AND "organization_assignments"."organization_id" = "membership_transfers"."source_organization_id"
                      AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
                      AND "organization_assignments"."revoked_at" IS NULL
                )
            )
            OR (
                "target_organization_id" =
                    NULLIF(current_setting('app.organization_id', true), '')::uuid
                AND "status" IN ('COMPLETED', 'REJECTED')
                AND EXISTS (
                    SELECT 1 FROM "organization_assignments"
                    WHERE "organization_assignments"."user_account_id" =
                            NULLIF(current_setting('app.user_account_id', true), '')::uuid
                      AND "organization_assignments"."tenant_id" = "membership_transfers"."tenant_id"
                      AND "organization_assignments"."organization_id" = "membership_transfers"."target_organization_id"
                      AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
                      AND "organization_assignments"."revoked_at" IS NULL
                )
            )
        )
    );

CREATE POLICY "transfer_approvals_scoped_read"
    ON "transfer_approvals"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND EXISTS (
            SELECT 1
            FROM "membership_transfers"
            WHERE "membership_transfers"."id" = "transfer_approvals"."transfer_id"
              AND "membership_transfers"."tenant_id" = "transfer_approvals"."tenant_id"
              AND (
                  "membership_transfers"."member_account_id" =
                      NULLIF(current_setting('app.user_account_id', true), '')::uuid
                  OR "membership_transfers"."initiated_by_account_id" =
                      NULLIF(current_setting('app.user_account_id', true), '')::uuid
                  OR EXISTS (
                      SELECT 1
                      FROM "organization_assignments"
                      WHERE "organization_assignments"."user_account_id" =
                              NULLIF(current_setting('app.user_account_id', true), '')::uuid
                        AND "organization_assignments"."tenant_id" = "transfer_approvals"."tenant_id"
                        AND "organization_assignments"."organization_id" IN (
                            "membership_transfers"."source_organization_id",
                            "membership_transfers"."target_organization_id"
                        )
                        AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
                        AND "organization_assignments"."revoked_at" IS NULL
                  )
              )
        )
    );

CREATE POLICY "transfer_approvals_secretary_insert"
    ON "transfer_approvals"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "approver_account_id" =
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND current_setting('app.membership_transfer_action', true) = 'true'
        AND EXISTS (
            SELECT 1
            FROM "membership_transfers"
            WHERE "membership_transfers"."id" = "transfer_approvals"."transfer_id"
              AND "membership_transfers"."tenant_id" = "transfer_approvals"."tenant_id"
              AND "membership_transfers"."initiated_by_account_id" <>
                    NULLIF(current_setting('app.user_account_id', true), '')::uuid
              AND (
                  (
                      "transfer_approvals"."stage" = 'SOURCE_RELEASE'
                      AND "transfer_approvals"."organization_id" =
                            "membership_transfers"."source_organization_id"
                      AND "membership_transfers"."status" = 'PENDING_SOURCE_APPROVAL'
                  )
                  OR (
                      "transfer_approvals"."stage" = 'RECEIVING_ACCEPTANCE'
                      AND "transfer_approvals"."organization_id" =
                            "membership_transfers"."target_organization_id"
                      AND "membership_transfers"."status" = 'PENDING_RECEIVING_APPROVAL'
                  )
              )
              AND EXISTS (
                  SELECT 1
                  FROM "organization_assignments"
                  WHERE "organization_assignments"."user_account_id" =
                          NULLIF(current_setting('app.user_account_id', true), '')::uuid
                    AND "organization_assignments"."tenant_id" = "transfer_approvals"."tenant_id"
                    AND "organization_assignments"."organization_id" =
                          "transfer_approvals"."organization_id"
                    AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
                    AND "organization_assignments"."revoked_at" IS NULL
              )
        )
    );

CREATE POLICY "memberships_transfer_source_read"
    ON "memberships"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND (
            current_setting('app.membership_transfer_action', true) = 'true'
            OR current_setting('app.membership_transfer_read', true) = 'true'
        )
        AND EXISTS (
            SELECT 1
            FROM "membership_transfers"
            WHERE "membership_transfers"."membership_id" = "memberships"."id"
              AND "membership_transfers"."tenant_id" = "memberships"."tenant_id"
              AND "membership_transfers"."source_organization_id" = "memberships"."organization_id"
              AND "membership_transfers"."target_organization_id" =
                    NULLIF(current_setting('app.transfer_target_organization_id', true), '')::uuid
        )
    );

CREATE POLICY "memberships_transfer_completion_update"
    ON "memberships"
    FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "status" = 'ACTIVE'
        AND current_setting('app.membership_transfer_action', true) = 'true'
        AND EXISTS (
            SELECT 1
            FROM "membership_transfers"
            JOIN "transfer_approvals" AS source_approval
              ON source_approval."transfer_id" = "membership_transfers"."id"
             AND source_approval."tenant_id" = "membership_transfers"."tenant_id"
             AND source_approval."stage" = 'SOURCE_RELEASE'
             AND source_approval."decision" = 'APPROVED'
            JOIN "transfer_approvals" AS target_approval
              ON target_approval."transfer_id" = "membership_transfers"."id"
             AND target_approval."tenant_id" = "membership_transfers"."tenant_id"
             AND target_approval."stage" = 'RECEIVING_ACCEPTANCE'
             AND target_approval."decision" = 'APPROVED'
            WHERE "membership_transfers"."membership_id" = "memberships"."id"
              AND "membership_transfers"."tenant_id" = "memberships"."tenant_id"
              AND "membership_transfers"."source_organization_id" = "memberships"."organization_id"
              AND "membership_transfers"."status" = 'PENDING_RECEIVING_APPROVAL'
              AND "membership_transfers"."target_organization_id" =
                    NULLIF(current_setting('app.transfer_target_organization_id', true), '')::uuid
        )
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "status" = 'TRANSFERRED'
        AND "ended_at" IS NOT NULL
        AND current_setting('app.membership_transfer_action', true) = 'true'
    );

CREATE POLICY "memberships_transfer_completion_insert"
    ON "memberships"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "status" = 'ACTIVE'
        AND "requested_by_account_id" IS NULL
        AND "joined_at" IS NOT NULL
        AND "ended_at" IS NULL
        AND current_setting('app.membership_transfer_action', true) = 'true'
        AND EXISTS (
            SELECT 1
            FROM "membership_transfers"
            JOIN "transfer_approvals" AS source_approval
              ON source_approval."transfer_id" = "membership_transfers"."id"
             AND source_approval."tenant_id" = "membership_transfers"."tenant_id"
             AND source_approval."stage" = 'SOURCE_RELEASE'
             AND source_approval."decision" = 'APPROVED'
            JOIN "transfer_approvals" AS target_approval
              ON target_approval."transfer_id" = "membership_transfers"."id"
             AND target_approval."tenant_id" = "membership_transfers"."tenant_id"
             AND target_approval."stage" = 'RECEIVING_ACCEPTANCE'
             AND target_approval."decision" = 'APPROVED'
            JOIN "memberships" AS source_membership
              ON source_membership."id" = "membership_transfers"."membership_id"
             AND source_membership."tenant_id" = "membership_transfers"."tenant_id"
             AND source_membership."status" = 'TRANSFERRED'
            WHERE "membership_transfers"."tenant_id" = "memberships"."tenant_id"
              AND "membership_transfers"."target_organization_id" = "memberships"."organization_id"
              AND "membership_transfers"."status" = 'PENDING_RECEIVING_APPROVAL'
              AND source_membership."person_id" = "memberships"."person_id"
        )
    );

CREATE POLICY "account_person_links_transfer_scoped_read"
    ON "account_person_links"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND EXISTS (
            SELECT 1
            FROM "memberships"
            JOIN "organization_assignments"
              ON "organization_assignments"."tenant_id" = "memberships"."tenant_id"
             AND "organization_assignments"."organization_id" = "memberships"."organization_id"
            WHERE "memberships"."person_id" = "account_person_links"."person_id"
              AND "memberships"."tenant_id" = "account_person_links"."tenant_id"
              AND "memberships"."organization_id" =
                    NULLIF(current_setting('app.organization_id', true), '')::uuid
              AND "memberships"."status" = 'ACTIVE'
              AND "organization_assignments"."user_account_id" =
                    NULLIF(current_setting('app.user_account_id', true), '')::uuid
              AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
              AND "organization_assignments"."revoked_at" IS NULL
        )
    );

GRANT SELECT, INSERT ON TABLE "membership_transfers" TO church_erp_app;
GRANT UPDATE ("status", "resolved_at", "updated_at")
    ON TABLE "membership_transfers" TO church_erp_app;
GRANT SELECT, INSERT ON TABLE "transfer_approvals" TO church_erp_app;
GRANT INSERT ON TABLE "memberships" TO church_erp_app;
GRANT UPDATE ("status", "ended_at", "updated_at")
    ON TABLE "memberships" TO church_erp_app;
