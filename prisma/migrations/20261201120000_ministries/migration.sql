-- Ministries, database layer (plan increment MI1; DEC-102 to DEC-104).
--
-- A ministry belongs to one organization. Its leaders are accounts assigned in
-- that organization (DEC-102); its participants are active or inactive members
-- (DEC-103). Names of participants are visible only to the ministry's own
-- leaders, Pastors, Membership Secretaries and the participant themself;
-- Organization Administrators and Auditors see counts only. Ministries are
-- archived, never deleted; leaders and participants are ended, never deleted,
-- so the rows remain as history (DEC-104).
-- Application authorization remains mandatory; these rules are defence in depth.
--
-- Every cross-table question a policy asks goes through a no-argument or
-- single-id SECURITY DEFINER function owned by the migration role, so no
-- policy reads a table whose own policies read back (no policy recursion).

-- 1. Tables.
CREATE TABLE "ministries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_by_account_id" UUID,
    "archived_at" TIMESTAMPTZ(6),
    "archived_by_account_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ministries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ministries_id_org_tenant_key" UNIQUE ("id", "organization_id", "tenant_id"),
    CONSTRAINT "ministries_organization_tenant_fkey"
        FOREIGN KEY ("organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ministries_created_by_fkey"
        FOREIGN KEY ("created_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ministries_archived_by_fkey"
        FOREIGN KEY ("archived_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ministries_name_check" CHECK (length(btrim("name")) BETWEEN 2 AND 120),
    CONSTRAINT "ministries_description_check"
        CHECK ("description" IS NULL OR length("description") <= 1000),
    CONSTRAINT "ministries_archive_pair_check"
        CHECK ("archived_at" IS NOT NULL OR "archived_by_account_id" IS NULL)
);

-- One current ministry per name in an organization (case-insensitive); an
-- archived ministry frees its name.
CREATE UNIQUE INDEX "ministries_org_name_active_key"
    ON "ministries"("tenant_id", "organization_id", lower(btrim("name")))
    WHERE "archived_at" IS NULL;
CREATE INDEX "ministries_org_idx" ON "ministries"("tenant_id", "organization_id");

CREATE TABLE "ministry_leaders" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "ministry_id" UUID NOT NULL,
    "user_account_id" UUID NOT NULL,
    "assigned_by_account_id" UUID,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(6),
    "removed_by_account_id" UUID,

    CONSTRAINT "ministry_leaders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ministry_leaders_ministry_fkey"
        FOREIGN KEY ("ministry_id", "organization_id", "tenant_id")
        REFERENCES "ministries"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ministry_leaders_account_fkey"
        FOREIGN KEY ("user_account_id") REFERENCES "user_accounts"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ministry_leaders_assigned_by_fkey"
        FOREIGN KEY ("assigned_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ministry_leaders_removed_by_fkey"
        FOREIGN KEY ("removed_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ministry_leaders_removal_pair_check"
        CHECK ("removed_at" IS NOT NULL OR "removed_by_account_id" IS NULL)
);

-- An account leads a ministry at most once at a time.
CREATE UNIQUE INDEX "ministry_leaders_active_key"
    ON "ministry_leaders"("ministry_id", "user_account_id") WHERE "removed_at" IS NULL;
CREATE INDEX "ministry_leaders_account_idx"
    ON "ministry_leaders"("tenant_id", "organization_id", "user_account_id");

CREATE TYPE "MinistryParticipationEnd" AS ENUM ('REMOVED', 'MEMBERSHIP_ENDED');

CREATE TABLE "ministry_participants" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "ministry_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "added_by_account_id" UUID,
    "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(6),
    "removed_by_account_id" UUID,
    "end_cause" "MinistryParticipationEnd",

    CONSTRAINT "ministry_participants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ministry_participants_ministry_fkey"
        FOREIGN KEY ("ministry_id", "organization_id", "tenant_id")
        REFERENCES "ministries"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    -- The member must belong to the ministry's organization.
    CONSTRAINT "ministry_participants_membership_fkey"
        FOREIGN KEY ("membership_id", "organization_id", "tenant_id")
        REFERENCES "memberships"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ministry_participants_added_by_fkey"
        FOREIGN KEY ("added_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ministry_participants_removed_by_fkey"
        FOREIGN KEY ("removed_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    -- Ended rows say how they ended; a removal by a person names that person.
    CONSTRAINT "ministry_participants_end_check"
        CHECK (
            ("removed_at" IS NULL AND "end_cause" IS NULL AND "removed_by_account_id" IS NULL)
            OR ("removed_at" IS NOT NULL AND "end_cause" = 'REMOVED' AND "removed_by_account_id" IS NOT NULL)
            OR ("removed_at" IS NOT NULL AND "end_cause" = 'MEMBERSHIP_ENDED' AND "removed_by_account_id" IS NULL)
        )
);

-- A member takes part in a ministry at most once at a time.
CREATE UNIQUE INDEX "ministry_participants_active_key"
    ON "ministry_participants"("ministry_id", "membership_id") WHERE "removed_at" IS NULL;
CREATE INDEX "ministry_participants_membership_idx"
    ON "ministry_participants"("tenant_id", "membership_id");

-- 2. Authority-check reads for the definer functions below (migration role
--    only, enabled for the length of one function call).
CREATE POLICY "ministry_leaders_authority_check"
    ON "ministry_leaders" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.authority_check', true) = 'true');
CREATE POLICY "ministry_participants_authority_check"
    ON "ministry_participants" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.authority_check', true) = 'true');
CREATE POLICY "memberships_authority_check"
    ON "memberships" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.authority_check', true) = 'true');
CREATE POLICY "ministries_authority_check"
    ON "ministries" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.authority_check', true) = 'true');
CREATE POLICY "account_person_links_authority_check"
    ON "account_person_links" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.authority_check', true) = 'true');

-- 3. Definer functions. Each answers only for the account, tenant and
--    organization already set for the transaction.

-- Does the caller lead this ministry? A leader needs a current assignment in
-- the organization: leadership lapses with the assignment (DEC-102).
CREATE FUNCTION "app_current_account_leads_ministry"(p_ministry_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result boolean;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT EXISTS (
        SELECT 1
        FROM public.ministry_leaders AS l
        JOIN public.organization_assignments AS a
          ON a.user_account_id = l.user_account_id
         AND a.organization_id = l.organization_id
         AND a.tenant_id = l.tenant_id
         AND a.revoked_at IS NULL
        WHERE l.ministry_id = p_ministry_id
          AND l.removed_at IS NULL
          AND l.user_account_id = NULLIF(current_setting('app.user_account_id', true), '')::uuid
          AND l.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND l.organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    ) INTO result;
    PERFORM set_config('app.authority_check', '', true);
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

-- Is this membership the caller's own (through their account-person link)?
CREATE FUNCTION "app_current_account_owns_membership"(p_membership_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result boolean;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT EXISTS (
        SELECT 1
        FROM public.memberships AS m
        JOIN public.account_person_links AS l
          ON l.person_id = m.person_id
         AND l.tenant_id = m.tenant_id
        WHERE m.id = p_membership_id
          AND l.user_account_id = NULLIF(current_setting('app.user_account_id', true), '')::uuid
          AND m.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND m.organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    ) INTO result;
    PERFORM set_config('app.authority_check', '', true);
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

-- Does the caller currently take part in this ministry?
CREATE FUNCTION "app_current_account_participates_in_ministry"(p_ministry_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result boolean;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT EXISTS (
        SELECT 1
        FROM public.ministry_participants AS p
        JOIN public.memberships AS m ON m.id = p.membership_id
        JOIN public.account_person_links AS l
          ON l.person_id = m.person_id
         AND l.tenant_id = m.tenant_id
        WHERE p.ministry_id = p_ministry_id
          AND p.removed_at IS NULL
          AND l.user_account_id = NULLIF(current_setting('app.user_account_id', true), '')::uuid
          AND p.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND p.organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    ) INTO result;
    PERFORM set_config('app.authority_check', '', true);
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

-- Current participants of a ministry, counting rows hidden from the caller
-- (DEC-103: Administrators and Auditors see counts only). Returns NULL unless
-- the caller may read the ministry itself.
CREATE FUNCTION "ministry_participant_count"(p_ministry_id uuid)
    RETURNS integer
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    total integer;
BEGIN
    -- COALESCE: a caller with no role gets NULL from the role function, and
    -- NOT (NULL OR false) would not take this branch.
    IF NOT COALESCE(
        public.app_current_organization_role() IN
            ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY', 'READ_ONLY_AUDITOR')
        OR public.app_current_account_leads_ministry(p_ministry_id),
        false
    ) THEN
        RETURN NULL;
    END IF;
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT count(*)::integer INTO total
    FROM public.ministry_participants AS p
    WHERE p.ministry_id = p_ministry_id
      AND p.removed_at IS NULL
      AND p.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
      AND p.organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid;
    PERFORM set_config('app.authority_check', '', true);
    RETURN total;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

-- Does this account hold a current assignment in the transaction's
-- organization? Used to check a new leader (DEC-102).
CREATE FUNCTION "app_account_assigned_in_organization"(p_account_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result boolean;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT EXISTS (
        SELECT 1 FROM public.organization_assignments AS a
        WHERE a.user_account_id = p_account_id
          AND a.revoked_at IS NULL
          AND a.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND a.organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
    ) INTO result;
    PERFORM set_config('app.authority_check', '', true);
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_current_account_leads_ministry"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_current_account_owns_membership"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_current_account_participates_in_ministry"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "ministry_participant_count"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_account_assigned_in_organization"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_current_account_leads_ministry"(uuid) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_current_account_owns_membership"(uuid) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_current_account_participates_in_ministry"(uuid) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "ministry_participant_count"(uuid) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_account_assigned_in_organization"(uuid) TO church_erp_app;

-- 4. Row-level security.
ALTER TABLE "ministries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ministries" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ministry_leaders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ministry_leaders" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ministry_participants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ministry_participants" FORCE ROW LEVEL SECURITY;

-- Ministries: every ministry for Administrators, Pastors, Secretaries and
-- Auditors; otherwise the ministries the caller leads or takes part in.
CREATE POLICY "ministries_read"
    ON "ministries" FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND (
            "app_current_organization_role"() IN
                ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY', 'READ_ONLY_AUDITOR')
            OR "app_current_account_leads_ministry"("id")
            OR "app_current_account_participates_in_ministry"("id")
        )
    );

-- Creating, renaming and archiving (DEC-104): Administrators and Pastors,
-- with the app.ministry_action purpose flag. Never deleted.
CREATE POLICY "ministries_create"
    ON "ministries" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "created_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "archived_at" IS NULL
        AND current_setting('app.ministry_action', true) = 'true'
        AND "app_current_organization_role"() IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER')
    );

CREATE POLICY "ministries_update"
    ON "ministries" FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "archived_at" IS NULL
        AND current_setting('app.ministry_action', true) = 'true'
        AND "app_current_organization_role"() IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER')
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.ministry_action', true) = 'true'
        AND "app_current_organization_role"() IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER')
        AND (
            "archived_at" IS NULL
            OR "archived_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        )
    );

-- Leaders: visible to Administrators, Pastors, Secretaries, Auditors and the
-- ministry's own leaders; named and removed by Administrators and Pastors.
CREATE POLICY "ministry_leaders_read"
    ON "ministry_leaders" FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND (
            "app_current_organization_role"() IN
                ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY', 'READ_ONLY_AUDITOR')
            OR "app_current_account_leads_ministry"("ministry_id")
        )
    );

CREATE POLICY "ministry_leaders_assign"
    ON "ministry_leaders" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "assigned_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "removed_at" IS NULL
        AND current_setting('app.ministry_action', true) = 'true'
        AND "app_current_organization_role"() IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER')
    );

CREATE POLICY "ministry_leaders_remove"
    ON "ministry_leaders" FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "removed_at" IS NULL
        AND current_setting('app.ministry_action', true) = 'true'
        AND "app_current_organization_role"() IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER')
    )
    WITH CHECK (
        "removed_at" IS NOT NULL
        AND "removed_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
    );

-- Participants (DEC-103): names for Pastors, Secretaries, the ministry's own
-- leaders and the participant themself. Administrators and Auditors are not
-- listed here: they use ministry_participant_count().
CREATE POLICY "ministry_participants_read"
    ON "ministry_participants" FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND (
            "app_current_organization_role"() IN ('PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
            OR "app_current_account_leads_ministry"("ministry_id")
            OR "app_current_account_owns_membership"("membership_id")
        )
    );

-- Adding and removing participants (DEC-104): Pastors, Secretaries and the
-- ministry's own leaders, with the purpose flag.
CREATE POLICY "ministry_participants_add"
    ON "ministry_participants" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "added_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "removed_at" IS NULL
        AND current_setting('app.ministry_action', true) = 'true'
        AND (
            "app_current_organization_role"() IN ('PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
            OR "app_current_account_leads_ministry"("ministry_id")
        )
    );

CREATE POLICY "ministry_participants_remove"
    ON "ministry_participants" FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "removed_at" IS NULL
        AND current_setting('app.ministry_action', true) = 'true'
        AND (
            "app_current_organization_role"() IN ('PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY')
            OR "app_current_account_leads_ministry"("ministry_id")
        )
    )
    WITH CHECK (
        "removed_at" IS NOT NULL
        AND "end_cause" = 'REMOVED'
        AND "removed_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
    );

-- Operator provisioning for tooling and test cleanup.
CREATE POLICY "ministries_operator_provisioning"
    ON "ministries" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');
CREATE POLICY "ministry_leaders_operator_provisioning"
    ON "ministry_leaders" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');
CREATE POLICY "ministry_participants_operator_provisioning"
    ON "ministry_participants" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

-- Ending participations when a membership ends (section 6) runs as the
-- migration role with its own flag.
CREATE POLICY "ministry_participants_membership_sync"
    ON "ministry_participants" FOR UPDATE TO church_erp_migrator
    USING (current_setting('app.ministry_membership_sync', true) = 'true')
    WITH CHECK (current_setting('app.ministry_membership_sync', true) = 'true');

-- Column grants: identities and organization never change; only the listed
-- columns can be updated, and nothing can be deleted.
REVOKE ALL ON TABLE "ministries", "ministry_leaders", "ministry_participants" FROM church_erp_app;
GRANT SELECT, INSERT ON TABLE "ministries", "ministry_leaders", "ministry_participants" TO church_erp_app;
GRANT UPDATE ("name", "description", "archived_at", "archived_by_account_id", "updated_at")
    ON TABLE "ministries" TO church_erp_app;
GRANT UPDATE ("removed_at", "removed_by_account_id")
    ON TABLE "ministry_leaders" TO church_erp_app;
GRANT UPDATE ("removed_at", "removed_by_account_id", "end_cause")
    ON TABLE "ministry_participants" TO church_erp_app;

-- 5. Consistency triggers (application role; operator tooling is exempt as a
--    break-glass path, as for member records).

-- An archived ministry is final: no edits, leaders or participants.
CREATE FUNCTION "ministries_check_update"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF current_user = 'church_erp_migrator' THEN
        RETURN NEW;
    END IF;
    IF OLD.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'An archived ministry cannot be changed.'
            USING ERRCODE = 'P0001', HINT = 'ministry_archived';
    END IF;
    IF NEW.archived_at IS NOT NULL AND NEW.archived_by_account_id IS NULL THEN
        RAISE EXCEPTION 'Archiving must record who archived the ministry.'
            USING ERRCODE = 'P0001', HINT = 'ministry_archive_actor';
    END IF;
    NEW.updated_at := CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "ministries_check_update"
    BEFORE UPDATE ON "ministries"
    FOR EACH ROW EXECUTE FUNCTION "ministries_check_update"();

-- The ministry of a new leader or participant must be current, read through
-- a definer function so the check sees it whatever the caller may read.
CREATE FUNCTION "ministry_is_current"(p_ministry_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result boolean;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT EXISTS (
        SELECT 1 FROM public.ministries AS m
        WHERE m.id = p_ministry_id
          AND m.archived_at IS NULL
          AND m.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    ) INTO result;
    PERFORM set_config('app.authority_check', '', true);
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "ministry_is_current"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "ministry_is_current"(uuid) TO church_erp_app;

CREATE FUNCTION "ministry_leaders_check_insert"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF current_user = 'church_erp_migrator' THEN
        RETURN NEW;
    END IF;
    IF NOT public.ministry_is_current(NEW.ministry_id) THEN
        RAISE EXCEPTION 'Leaders cannot be named for an archived ministry.'
            USING ERRCODE = 'P0001', HINT = 'ministry_archived';
    END IF;
    IF NOT public.app_account_assigned_in_organization(NEW.user_account_id) THEN
        RAISE EXCEPTION 'A ministry leader must hold a role in this organization.'
            USING ERRCODE = 'P0001', HINT = 'ministry_leader_not_assigned';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "ministry_leaders_check_insert"
    BEFORE INSERT ON "ministry_leaders"
    FOR EACH ROW EXECUTE FUNCTION "ministry_leaders_check_insert"();

CREATE FUNCTION "ministry_lock_membership"(p_membership_id uuid)
    RETURNS void
    LANGUAGE sql
    SET search_path = pg_catalog, public
AS $$
    SELECT pg_advisory_xact_lock(hashtextextended('ministry-membership:' || p_membership_id::text, 0));
$$;

CREATE FUNCTION "ministry_participants_check_insert"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
DECLARE
    member_status text;
BEGIN
    IF current_user = 'church_erp_migrator' THEN
        RETURN NEW;
    END IF;
    IF NOT public.ministry_is_current(NEW.ministry_id) THEN
        RAISE EXCEPTION 'Participants cannot be added to an archived ministry.'
            USING ERRCODE = 'P0001', HINT = 'ministry_archived';
    END IF;
    -- DEC-103: active or inactive members only. The per-membership lock is
    -- also taken when a membership ends (section 6), so a status change and
    -- this check cannot interleave.
    PERFORM public.ministry_lock_membership(NEW.membership_id);
    SELECT status::text INTO member_status
    FROM public.memberships WHERE id = NEW.membership_id;
    IF member_status IS NULL OR member_status NOT IN ('ACTIVE', 'INACTIVE') THEN
        RAISE EXCEPTION 'Only active or inactive members can take part in a ministry.'
            USING ERRCODE = 'P0001', HINT = 'ministry_member_not_eligible';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "ministry_participants_check_insert"
    BEFORE INSERT ON "ministry_participants"
    FOR EACH ROW EXECUTE FUNCTION "ministry_participants_check_insert"();

-- 6. A membership that leaves ACTIVE/INACTIVE (terminated, transferred and so
--    on) ends its current participations, recorded as MEMBERSHIP_ENDED. Runs
--    as the migration role so it reaches rows the person changing the
--    membership cannot see.
CREATE FUNCTION "memberships_end_ministry_participation"()
    RETURNS trigger
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.status::text NOT IN ('ACTIVE', 'INACTIVE')
       AND OLD.status::text IN ('ACTIVE', 'INACTIVE') THEN
        PERFORM public.ministry_lock_membership(NEW.id);
        PERFORM set_config('app.ministry_membership_sync', 'true', true);
        PERFORM set_config('app.authority_check', 'true', true);
        UPDATE public.ministry_participants
           SET removed_at = CURRENT_TIMESTAMP,
               end_cause = 'MEMBERSHIP_ENDED'
         WHERE membership_id = NEW.id
           AND removed_at IS NULL;
        PERFORM set_config('app.ministry_membership_sync', '', true);
        PERFORM set_config('app.authority_check', '', true);
    END IF;
    RETURN NEW;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.ministry_membership_sync', '', true);
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "memberships_end_ministry_participation"() FROM PUBLIC;

CREATE TRIGGER "memberships_end_ministry_participation"
    AFTER UPDATE OF "status" ON "memberships"
    FOR EACH ROW EXECUTE FUNCTION "memberships_end_ministry_participation"();
