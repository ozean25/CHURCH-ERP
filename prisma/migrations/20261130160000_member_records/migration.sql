-- Member record management, database layer (plan increment M1;
-- DEC-087 to DEC-090, CH-06 §7).
--
-- Adds staff-created memberships, secretary corrections and lifecycle status
-- changes, an append-only membership history, and database enforcement of the
-- CH-06 status-transition table. Application authorization remains mandatory;
-- these rules are defence in depth.
--
-- Pre-deployment check for environments with existing data (the unique index
-- in section 5 fails if this returns rows):
--   SELECT tenant_id, organization_id, lower(btrim(membership_number)), count(*)
--   FROM memberships WHERE membership_number IS NOT NULL
--   GROUP BY 1, 2, 3 HAVING count(*) > 1;

-- 1. Who created a staff-added membership (requested_by_account_id remains the
--    self-service requester).
ALTER TABLE "memberships"
    ADD COLUMN "created_by_account_id" UUID;
ALTER TABLE "memberships"
    ADD CONSTRAINT "memberships_created_by_account_id_fkey"
    FOREIGN KEY ("created_by_account_id")
    REFERENCES "user_accounts"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;

-- 2. Secretary check used by the policies below. A no-argument SECURITY
--    DEFINER function answering only for the transaction's account, tenant and
--    organization (same pattern as app_current_account_administers_organization).
CREATE FUNCTION "app_current_account_is_membership_secretary"()
    RETURNS boolean
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    is_secretary boolean;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT EXISTS (
        SELECT 1
        FROM public.organization_assignments AS a
        WHERE a.user_account_id =
              NULLIF(current_setting('app.user_account_id', true), '')::uuid
          AND a.tenant_id =
              NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND a.organization_id =
              NULLIF(current_setting('app.organization_id', true), '')::uuid
          AND a.role = 'MEMBERSHIP_SECRETARY'
          AND a.revoked_at IS NULL
    ) INTO is_secretary;
    PERFORM set_config('app.authority_check', '', true);
    RETURN is_secretary;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_current_account_is_membership_secretary"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_current_account_is_membership_secretary"()
    TO church_erp_app;

-- 3. Staff-created people and memberships (DEC-087, DEC-088). Enabled only by
--    the app.member_record_action purpose flag.
CREATE POLICY "people_secretary_insert"
    ON "people"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND current_setting('app.member_record_action', true) = 'true'
        AND "app_current_account_is_membership_secretary"()
    );

CREATE POLICY "memberships_secretary_insert"
    ON "memberships"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "status" = 'PENDING_APPROVAL'
        AND "requested_by_account_id" IS NULL
        AND "created_by_account_id" =
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "ended_at" IS NULL
        AND current_setting('app.member_record_action', true) = 'true'
        AND "app_current_account_is_membership_secretary"()
    );

-- 4. Secretary corrections and lifecycle changes (DEC-089). The column grants
--    below limit what can change; the trigger in section 6 limits how status
--    can change. Transferred and rejected memberships are closed to edits.
CREATE POLICY "memberships_secretary_lifecycle_update"
    ON "memberships"
    FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "status" NOT IN ('TRANSFERRED', 'REJECTED')
        AND current_setting('app.member_record_action', true) = 'true'
        AND "app_current_account_is_membership_secretary"()
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.member_record_action', true) = 'true'
        AND "app_current_account_is_membership_secretary"()
    );

CREATE POLICY "people_secretary_correction_update"
    ON "people"
    FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND current_setting('app.member_record_action', true) = 'true'
        AND "app_current_account_is_membership_secretary"()
        AND EXISTS (
            SELECT 1
            FROM "memberships"
            WHERE "memberships"."person_id" = "people"."id"
              AND "memberships"."tenant_id" = "people"."tenant_id"
              AND "memberships"."organization_id" =
                  NULLIF(current_setting('app.organization_id', true), '')::uuid
              AND "memberships"."status" NOT IN ('TRANSFERRED', 'REJECTED')
        )
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND current_setting('app.member_record_action', true) = 'true'
        AND "app_current_account_is_membership_secretary"()
    );

GRANT UPDATE ("given_name", "middle_name", "family_name", "updated_at")
    ON TABLE "people" TO church_erp_app;
GRANT UPDATE ("membership_number", "joined_at", "ended_at", "status", "updated_at")
    ON TABLE "memberships" TO church_erp_app;

-- 5. Membership numbers are unique within an organization, ignoring case and
--    surrounding whitespace.
CREATE UNIQUE INDEX "memberships_org_membership_number_key"
    ON "memberships"("tenant_id", "organization_id", lower(btrim("membership_number")))
    WHERE "membership_number" IS NOT NULL;

-- 6. CH-06 §7.1 transition table, enforced for the application role. Also
--    enforces that whoever requested or created a pending membership cannot
--    approve or reject it (DEC-076, DEC-087). Operator tooling (migration role)
--    is exempt as a break-glass path.
CREATE FUNCTION "memberships_enforce_status_transition"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
DECLARE
    actor uuid := NULLIF(current_setting('app.user_account_id', true), '')::uuid;
BEGIN
    IF NOT pg_has_role(current_user, 'church_erp_app', 'USAGE')
       OR NEW.status = OLD.status THEN
        RETURN NEW;
    END IF;

    IF NOT (
        (OLD.status = 'PENDING_VERIFICATION' AND NEW.status = 'PENDING_APPROVAL')
        OR (OLD.status = 'PENDING_APPROVAL' AND NEW.status IN ('ACTIVE', 'REJECTED'))
        OR (OLD.status = 'ACTIVE' AND NEW.status IN ('TRANSFER_PENDING', 'TRANSFERRED', 'INACTIVE', 'TERMINATED'))
        OR (OLD.status = 'TRANSFER_PENDING' AND NEW.status IN ('ACTIVE', 'TRANSFERRED'))
        OR (OLD.status = 'INACTIVE' AND NEW.status IN ('ACTIVE', 'TERMINATED'))
    ) THEN
        RAISE EXCEPTION 'Membership status cannot change from % to %.', OLD.status, NEW.status
            USING ERRCODE = 'P0001', HINT = 'invalid_membership_transition';
    END IF;

    IF OLD.status = 'PENDING_APPROVAL'
       AND actor IS NOT NULL
       AND (actor = OLD.requested_by_account_id OR actor = OLD.created_by_account_id) THEN
        RAISE EXCEPTION 'The account that requested or created a membership cannot decide it.'
            USING ERRCODE = 'P0001', HINT = 'membership_self_decision';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "memberships_enforce_status_transition"
    BEFORE UPDATE OF "status" ON "memberships"
    FOR EACH ROW
    EXECUTE FUNCTION "memberships_enforce_status_transition"();

-- 7. Append-only membership history (CH-04 §6.8). The application may insert
--    and read; it has no UPDATE or DELETE privilege, so history cannot be
--    rewritten (CH-06 §7.2).
CREATE TYPE "MembershipHistoryEvent" AS ENUM (
    'CREATED',
    'STATUS_CHANGED',
    'CORRECTED'
);

CREATE TABLE "membership_history" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "event" "MembershipHistoryEvent" NOT NULL,
    "from_status" "MembershipStatus",
    "to_status" "MembershipStatus",
    "changes" JSONB,
    "reason" TEXT,
    "actor_account_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "membership_history_membership_fkey"
        FOREIGN KEY ("membership_id", "organization_id", "tenant_id")
        REFERENCES "memberships"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT "membership_history_actor_account_id_fkey"
        FOREIGN KEY ("actor_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE SET NULL
        ON UPDATE CASCADE,
    -- Status changes and corrections must say why (DEC-089, CH-06 §7.2).
    CONSTRAINT "membership_history_reason_required"
        CHECK (
            "event" = 'CREATED'
            OR ("reason" IS NOT NULL AND length(btrim("reason")) BETWEEN 3 AND 500)
        ),
    CONSTRAINT "membership_history_status_change_shape"
        CHECK (
            "event" <> 'STATUS_CHANGED'
            OR ("from_status" IS NOT NULL AND "to_status" IS NOT NULL AND "from_status" <> "to_status")
        ),
    CONSTRAINT "membership_history_correction_shape"
        CHECK ("event" <> 'CORRECTED' OR "changes" IS NOT NULL)
);

CREATE INDEX "membership_history_membership_idx"
    ON "membership_history"("tenant_id", "membership_id", "occurred_at");

ALTER TABLE "membership_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "membership_history" FORCE ROW LEVEL SECURITY;

CREATE POLICY "membership_history_org_read"
    ON "membership_history"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
    );

CREATE POLICY "membership_history_secretary_insert"
    ON "membership_history"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "actor_account_id" =
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "app_current_account_is_membership_secretary"()
    );

CREATE POLICY "membership_history_operator_provisioning"
    ON "membership_history"
    FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

REVOKE ALL ON TABLE "membership_history" FROM church_erp_app;
GRANT SELECT, INSERT ON TABLE "membership_history" TO church_erp_app;
