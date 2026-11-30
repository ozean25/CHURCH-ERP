-- Attendance, database layer (plan increment A1; DEC-091 to DEC-094).
--
-- Sessions hold the totals; records hold which members attended; history
-- holds corrections. Totals and who-attended are separated by role so that
-- attendance names are not visible to every leader (CH-10 §8.3, DEC-093).
-- Application authorization remains mandatory; these rules are defence in depth.

-- 1. The caller's role in the transaction's organization. Organization
--    Administrator and Pastor roles count only with MFA enrolled (DEC-082).
--    A no-argument SECURITY DEFINER function, as for the other authority
--    checks; one active assignment per account and organization (DEC-085).
CREATE FUNCTION "app_current_organization_role"()
    RETURNS "OrganizationRole"
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    current_role_value "OrganizationRole";
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT a.role INTO current_role_value
    FROM public.organization_assignments AS a
    LEFT JOIN public.mfa_credentials AS m
      ON m.user_account_id = a.user_account_id
     AND m.enabled_at IS NOT NULL
    WHERE a.user_account_id =
          NULLIF(current_setting('app.user_account_id', true), '')::uuid
      AND a.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
      AND a.organization_id =
          NULLIF(current_setting('app.organization_id', true), '')::uuid
      AND a.revoked_at IS NULL
      AND (
          a.role NOT IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER')
          OR m.id IS NOT NULL
      )
    LIMIT 1;
    PERFORM set_config('app.authority_check', '', true);
    RETURN current_role_value;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_current_organization_role"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_current_organization_role"() TO church_erp_app;

-- 2. Sessions: a named gathering at an instant (DEC-094) with its totals.
CREATE TABLE "attendance_sessions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "gathering_name" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "headcount_total" INTEGER NOT NULL,
    "visitor_count" INTEGER NOT NULL DEFAULT 0,
    "recorded_by_account_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_sessions_id_org_tenant_key"
        UNIQUE ("id", "organization_id", "tenant_id"),
    CONSTRAINT "attendance_sessions_organization_tenant_fkey"
        FOREIGN KEY ("organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "attendance_sessions_recorded_by_fkey"
        FOREIGN KEY ("recorded_by_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "attendance_sessions_gathering_name_check"
        CHECK (length(btrim("gathering_name")) BETWEEN 1 AND 120),
    CONSTRAINT "attendance_sessions_counts_check"
        CHECK (
            "headcount_total" BETWEEN 0 AND 1000000
            AND "visitor_count" >= 0
            AND "visitor_count" <= "headcount_total"
        )
);

-- The same gathering (case-insensitive) cannot be recorded twice at the same
-- time in an organization (DEC-094).
CREATE UNIQUE INDEX "attendance_sessions_org_gathering_time_key"
    ON "attendance_sessions"("tenant_id", "organization_id", lower(btrim("gathering_name")), "occurred_at");
CREATE INDEX "attendance_sessions_org_time_idx"
    ON "attendance_sessions"("tenant_id", "organization_id", "occurred_at");

-- 3. Records: which members attended (optional per DEC-091).
CREATE TABLE "attendance_records" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "recorded_by_account_id" UUID,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_records_session_fkey"
        FOREIGN KEY ("session_id", "organization_id", "tenant_id")
        REFERENCES "attendance_sessions"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    -- The member must belong to the session's organization.
    CONSTRAINT "attendance_records_membership_fkey"
        FOREIGN KEY ("membership_id", "organization_id", "tenant_id")
        REFERENCES "memberships"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "attendance_records_recorded_by_fkey"
        FOREIGN KEY ("recorded_by_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE
);

-- A member is marked at most once per session (DEC-094).
CREATE UNIQUE INDEX "attendance_records_session_membership_key"
    ON "attendance_records"("session_id", "membership_id");
CREATE INDEX "attendance_records_membership_idx"
    ON "attendance_records"("tenant_id", "membership_id");

-- 4. History: session corrections and counts of member changes. Member
--    identities are never stored here, so history can be read as widely as
--    totals without revealing who attended.
CREATE TYPE "AttendanceHistoryEvent" AS ENUM (
    'RECORDED',
    'CORRECTED',
    'MEMBERS_UPDATED'
);

CREATE TABLE "attendance_history" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "event" "AttendanceHistoryEvent" NOT NULL,
    "changes" JSONB,
    "reason" TEXT,
    "actor_account_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_history_session_fkey"
        FOREIGN KEY ("session_id", "organization_id", "tenant_id")
        REFERENCES "attendance_sessions"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "attendance_history_actor_fkey"
        FOREIGN KEY ("actor_account_id")
        REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    -- Corrections must say why and what changed (DEC-092).
    CONSTRAINT "attendance_history_correction_shape"
        CHECK (
            "event" <> 'CORRECTED'
            OR (
                "reason" IS NOT NULL
                AND length(btrim("reason")) BETWEEN 3 AND 500
                AND "changes" IS NOT NULL
                AND jsonb_typeof("changes") = 'object'
                AND "changes" <> '{}'::jsonb
            )
        ),
    -- Member changes record counts only, never which members.
    CONSTRAINT "attendance_history_members_shape"
        CHECK (
            "event" <> 'MEMBERS_UPDATED'
            OR (
                "changes" IS NOT NULL
                AND jsonb_typeof("changes") = 'object'
                AND ("changes" - 'added' - 'removed') = '{}'::jsonb
                AND (
                    COALESCE(("changes"->>'removed')::int, 0) = 0
                    OR ("reason" IS NOT NULL AND length(btrim("reason")) BETWEEN 3 AND 500)
                )
            )
        )
);

CREATE INDEX "attendance_history_session_idx"
    ON "attendance_history"("tenant_id", "session_id", "occurred_at");

-- 5. Row-level security.
ALTER TABLE "attendance_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance_sessions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "attendance_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance_records" FORCE ROW LEVEL SECURITY;
ALTER TABLE "attendance_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance_history" FORCE ROW LEVEL SECURITY;

-- Totals (DEC-093): Administrators, Pastors, Secretaries, Auditors.
CREATE POLICY "attendance_sessions_read"
    ON "attendance_sessions" FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "app_current_organization_role"() IN
            ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY', 'READ_ONLY_AUDITOR')
    );

-- Recording and correcting totals (DEC-092): Administrators, Pastors,
-- Secretaries, with the app.attendance_action purpose flag.
CREATE POLICY "attendance_sessions_record"
    ON "attendance_sessions" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "recorded_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND current_setting('app.attendance_action', true) = 'true'
        AND "app_current_organization_role"() IN
            ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
    );

CREATE POLICY "attendance_sessions_correct"
    ON "attendance_sessions" FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.attendance_action', true) = 'true'
        AND "app_current_organization_role"() IN
            ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.attendance_action', true) = 'true'
        AND "app_current_organization_role"() IN
            ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
    );

-- Who attended (DEC-093) and marking members (DEC-092): Pastors and
-- Secretaries only. Administrators can neither see nor change these rows.
CREATE POLICY "attendance_records_read"
    ON "attendance_records" FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "app_current_organization_role"() IN ('PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
    );

CREATE POLICY "attendance_records_mark"
    ON "attendance_records" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "recorded_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND current_setting('app.attendance_action', true) = 'true'
        AND "app_current_organization_role"() IN ('PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
    );

CREATE POLICY "attendance_records_unmark"
    ON "attendance_records" FOR DELETE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.attendance_action', true) = 'true'
        AND "app_current_organization_role"() IN ('PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
    );

-- History: read with totals, written by recorders as themselves.
CREATE POLICY "attendance_history_read"
    ON "attendance_history" FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "app_current_organization_role"() IN
            ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY', 'READ_ONLY_AUDITOR')
    );

CREATE POLICY "attendance_history_write"
    ON "attendance_history" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "actor_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "app_current_organization_role"() IN
            ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
    );

-- Definer-only read of records for the consistency check (section 6), and
-- operator provisioning for tooling and test cleanup.
CREATE POLICY "attendance_records_authority_check"
    ON "attendance_records" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.authority_check', true) = 'true');

CREATE POLICY "attendance_sessions_operator_provisioning"
    ON "attendance_sessions" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');
CREATE POLICY "attendance_records_operator_provisioning"
    ON "attendance_records" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');
CREATE POLICY "attendance_history_operator_provisioning"
    ON "attendance_history" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

REVOKE ALL ON TABLE "attendance_sessions", "attendance_records", "attendance_history"
    FROM church_erp_app;
GRANT SELECT, INSERT ON TABLE "attendance_sessions" TO church_erp_app;
GRANT UPDATE ("gathering_name", "occurred_at", "headcount_total", "visitor_count", "updated_at")
    ON TABLE "attendance_sessions" TO church_erp_app;
GRANT SELECT, INSERT, DELETE ON TABLE "attendance_records" TO church_erp_app;
GRANT SELECT, INSERT ON TABLE "attendance_history" TO church_erp_app;

-- 6. Consistency: headcount_total >= visitor_count + members marked
--    (DEC-091). The count must include rows the caller cannot see (an
--    Administrator correcting a headcount cannot read records), so it runs in
--    a definer function limited to the transaction's tenant. Changes to one
--    session are serialized with a transaction-scoped advisory lock so two
--    concurrent marks cannot both take the last place.
CREATE FUNCTION "attendance_session_marked_count"(p_session_id uuid)
    RETURNS integer
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    marked integer;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT count(*)::integer INTO marked
    FROM public.attendance_records AS r
    WHERE r.session_id = p_session_id
      AND r.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid;
    PERFORM set_config('app.authority_check', '', true);
    RETURN marked;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "attendance_session_marked_count"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "attendance_session_marked_count"(uuid) TO church_erp_app;

CREATE FUNCTION "attendance_lock_session"(p_session_id uuid)
    RETURNS void
    LANGUAGE sql
    SET search_path = pg_catalog, public
AS $$
    SELECT pg_advisory_xact_lock(hashtextextended('attendance-session:' || p_session_id::text, 0));
$$;

CREATE FUNCTION "attendance_records_check_mark"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
DECLARE
    session_row public.attendance_sessions%ROWTYPE;
    member_status text;
BEGIN
    PERFORM public.attendance_lock_session(NEW.session_id);

    SELECT * INTO session_row FROM public.attendance_sessions WHERE id = NEW.session_id;
    -- Only current members may be marked present (A1 implementation point).
    SELECT status::text INTO member_status FROM public.memberships WHERE id = NEW.membership_id;
    IF member_status IS NULL OR member_status NOT IN ('ACTIVE', 'INACTIVE') THEN
        RAISE EXCEPTION 'Only active or inactive members can be marked present.'
            USING ERRCODE = 'P0001', HINT = 'attendance_member_not_eligible';
    END IF;

    IF session_row.id IS NOT NULL
       AND public.attendance_session_marked_count(NEW.session_id) + 1 + session_row.visitor_count
           > session_row.headcount_total THEN
        RAISE EXCEPTION 'Marked members and visitors cannot exceed the headcount total.'
            USING ERRCODE = 'P0001', HINT = 'attendance_headcount_exceeded';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "attendance_records_check_mark"
    BEFORE INSERT ON "attendance_records"
    FOR EACH ROW EXECUTE FUNCTION "attendance_records_check_mark"();

CREATE FUNCTION "attendance_sessions_check_counts"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM public.attendance_lock_session(NEW.id);
    IF public.attendance_session_marked_count(NEW.id) + NEW.visitor_count > NEW.headcount_total THEN
        RAISE EXCEPTION 'Marked members and visitors cannot exceed the headcount total.'
            USING ERRCODE = 'P0001', HINT = 'attendance_headcount_exceeded';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "attendance_sessions_check_counts"
    BEFORE UPDATE OF "headcount_total", "visitor_count" ON "attendance_sessions"
    FOR EACH ROW EXECUTE FUNCTION "attendance_sessions_check_counts"();
