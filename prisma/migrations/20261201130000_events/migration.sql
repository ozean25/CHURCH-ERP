-- Events, database layer (plan increment EV1; DEC-108 to DEC-111).
--
-- An event is for the whole church or for one ministry. Organization-wide
-- readers see every event; a ministry's own leaders see and manage that
-- ministry's events; members see events that were published for the church
-- or for a ministry they take part in. Drafts never reach members. Events
-- move Draft -> Published -> Cancelled, are never deleted, and who published
-- or cancelled them is recorded by the database, not supplied by the caller.
-- Application authorization remains mandatory; these rules are defence in depth.

-- 1. Types and table.
CREATE TYPE "EventStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CANCELLED');
CREATE TYPE "EventAudience" AS ENUM ('CHURCH', 'MINISTRY');

CREATE TABLE "events" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "venue" TEXT,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "audience" "EventAudience" NOT NULL DEFAULT 'CHURCH',
    "ministry_id" UUID,
    "status" "EventStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_account_id" UUID,
    "published_at" TIMESTAMPTZ(6),
    "published_by_account_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_account_id" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "events_organization_tenant_fkey"
        FOREIGN KEY ("organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    -- A ministry event belongs to a ministry of the same organization.
    CONSTRAINT "events_ministry_fkey"
        FOREIGN KEY ("ministry_id", "organization_id", "tenant_id")
        REFERENCES "ministries"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "events_created_by_fkey"
        FOREIGN KEY ("created_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "events_published_by_fkey"
        FOREIGN KEY ("published_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "events_cancelled_by_fkey"
        FOREIGN KEY ("cancelled_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "events_title_check" CHECK (length(btrim("title")) BETWEEN 2 AND 150),
    CONSTRAINT "events_description_check"
        CHECK ("description" IS NULL OR length("description") <= 4000),
    CONSTRAINT "events_venue_check" CHECK ("venue" IS NULL OR length(btrim("venue")) BETWEEN 1 AND 200),
    -- DEC-109: coherent timing, at most 31 days long.
    CONSTRAINT "events_timing_check"
        CHECK ("ends_at" > "starts_at" AND "ends_at" <= "starts_at" + interval '31 days'),
    -- DEC-110: church-wide events have no ministry; ministry events name one.
    CONSTRAINT "events_audience_check"
        CHECK (("audience" = 'CHURCH') = ("ministry_id" IS NULL)),
    -- Each status carries exactly its own facts. A cancelled event keeps its
    -- publication facts if it had been published.
    CONSTRAINT "events_status_shape_check"
        CHECK (
            (
                "status" = 'DRAFT'
                AND "published_at" IS NULL AND "published_by_account_id" IS NULL
                AND "cancelled_at" IS NULL AND "cancelled_by_account_id" IS NULL AND "cancel_reason" IS NULL
            )
            OR (
                "status" = 'PUBLISHED'
                AND "published_at" IS NOT NULL
                AND "cancelled_at" IS NULL AND "cancelled_by_account_id" IS NULL AND "cancel_reason" IS NULL
            )
            OR (
                "status" = 'CANCELLED'
                AND "cancelled_at" IS NOT NULL
                AND "cancel_reason" IS NOT NULL
                AND length(btrim("cancel_reason")) BETWEEN 3 AND 500
            )
        )
);

CREATE INDEX "events_org_start_idx" ON "events"("tenant_id", "organization_id", "starts_at");
CREATE INDEX "events_ministry_idx" ON "events"("tenant_id", "ministry_id");

-- 2. Does the caller belong to the transaction's organization? Staff through
--    a current assignment; members through their person link and a current
--    membership (not rejected, terminated or transferred).
CREATE FUNCTION "app_current_account_belongs_to_organization"()
    RETURNS boolean
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result boolean;
    account_id uuid := NULLIF(current_setting('app.user_account_id', true), '')::uuid;
    tenant uuid := NULLIF(current_setting('app.tenant_id', true), '')::uuid;
    organization uuid := NULLIF(current_setting('app.organization_id', true), '')::uuid;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT EXISTS (
        SELECT 1 FROM public.organization_assignments AS a
        WHERE a.user_account_id = account_id
          AND a.tenant_id = tenant
          AND a.organization_id = organization
          AND a.revoked_at IS NULL
    ) OR EXISTS (
        SELECT 1
        FROM public.account_person_links AS l
        JOIN public.memberships AS m
          ON m.person_id = l.person_id
         AND m.tenant_id = l.tenant_id
        WHERE l.user_account_id = account_id
          AND m.tenant_id = tenant
          AND m.organization_id = organization
          AND m.status::text NOT IN ('REJECTED', 'TERMINATED', 'TRANSFERRED')
    ) INTO result;
    PERFORM set_config('app.authority_check', '', true);
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_current_account_belongs_to_organization"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_current_account_belongs_to_organization"() TO church_erp_app;

-- 3. Row-level security.
ALTER TABLE "events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "events" FORCE ROW LEVEL SECURITY;

-- DEC-108/DEC-110. COALESCE: the role function returns NULL for a caller
-- with no role, and NULL must mean "no", not "unknown".
CREATE POLICY "events_read"
    ON "events" FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND (
            COALESCE("app_current_organization_role"() IN (
                'ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'MEMBERSHIP_SECRETARY',
                'COMMUNICATIONS_OFFICER', 'READ_ONLY_AUDITOR'
            ), false)
            OR ("ministry_id" IS NOT NULL AND "app_current_account_leads_ministry"("ministry_id"))
            OR (
                -- Published (and, if later cancelled, still shown as cancelled).
                "published_at" IS NOT NULL
                AND (
                    ("audience" = 'CHURCH' AND "app_current_account_belongs_to_organization"())
                    OR (
                        "audience" = 'MINISTRY'
                        AND "app_current_account_participates_in_ministry"("ministry_id")
                    )
                )
            )
        )
    );

-- Creating (always as a draft) and changing: Administrators and Pastors for
-- every event, a ministry's own leaders for that ministry's events only.
CREATE POLICY "events_create"
    ON "events" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "created_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "status" = 'DRAFT'
        AND current_setting('app.event_action', true) = 'true'
        AND (
            COALESCE("app_current_organization_role"() IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER'), false)
            OR ("ministry_id" IS NOT NULL AND "app_current_account_leads_ministry"("ministry_id"))
        )
    );

-- USING checks the event as it was; WITH CHECK the event as it will be, so a
-- leader can neither take over another ministry's event nor move theirs out
-- of their ministry.
CREATE POLICY "events_update"
    ON "events" FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.event_action', true) = 'true'
        AND (
            COALESCE("app_current_organization_role"() IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER'), false)
            OR ("ministry_id" IS NOT NULL AND "app_current_account_leads_ministry"("ministry_id"))
        )
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.event_action', true) = 'true'
        AND (
            COALESCE("app_current_organization_role"() IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER'), false)
            OR ("ministry_id" IS NOT NULL AND "app_current_account_leads_ministry"("ministry_id"))
        )
    );

CREATE POLICY "events_operator_provisioning"
    ON "events" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

-- Identity, organization and creator never change; nothing is deleted.
REVOKE ALL ON TABLE "events" FROM church_erp_app;
GRANT SELECT, INSERT ON TABLE "events" TO church_erp_app;
GRANT UPDATE (
    "title", "description", "venue", "starts_at", "ends_at", "audience", "ministry_id",
    "status", "published_at", "published_by_account_id",
    "cancelled_at", "cancelled_by_account_id", "cancel_reason", "updated_at"
) ON TABLE "events" TO church_erp_app;

-- 4. Lifecycle and consistency (application role; operator tooling is exempt
--    as a break-glass path).
CREATE FUNCTION "events_check_insert"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF current_user = 'church_erp_migrator' THEN
        RETURN NEW;
    END IF;
    IF NEW.ministry_id IS NOT NULL AND NOT public.ministry_is_current(NEW.ministry_id) THEN
        RAISE EXCEPTION 'Events cannot be created for an archived ministry.'
            USING ERRCODE = 'P0001', HINT = 'event_ministry_archived';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "events_check_insert"
    BEFORE INSERT ON "events"
    FOR EACH ROW EXECUTE FUNCTION "events_check_insert"();

-- DEC-109: Draft -> Published -> Cancelled; Cancelled is final; publication
-- and cancellation facts are set here from the transaction's account.
CREATE FUNCTION "events_check_update"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
DECLARE
    actor uuid := NULLIF(current_setting('app.user_account_id', true), '')::uuid;
BEGIN
    IF current_user = 'church_erp_migrator' THEN
        RETURN NEW;
    END IF;
    IF OLD.status = 'CANCELLED' THEN
        RAISE EXCEPTION 'A cancelled event cannot be changed.'
            USING ERRCODE = 'P0001', HINT = 'event_cancelled';
    END IF;
    IF OLD.status = 'PUBLISHED' AND NEW.status = 'DRAFT' THEN
        RAISE EXCEPTION 'A published event cannot return to draft; cancel it instead.'
            USING ERRCODE = 'P0001', HINT = 'event_unpublish';
    END IF;

    IF NEW.status = 'PUBLISHED' AND OLD.status = 'DRAFT' THEN
        NEW.published_at := CURRENT_TIMESTAMP;
        NEW.published_by_account_id := actor;
    ELSE
        -- Publication facts are never edited directly.
        NEW.published_at := OLD.published_at;
        NEW.published_by_account_id := OLD.published_by_account_id;
    END IF;

    IF NEW.status = 'CANCELLED' THEN
        NEW.cancelled_at := CURRENT_TIMESTAMP;
        NEW.cancelled_by_account_id := actor;
    ELSE
        NEW.cancelled_at := NULL;
        NEW.cancelled_by_account_id := NULL;
        NEW.cancel_reason := NULL;
    END IF;

    IF NEW.ministry_id IS DISTINCT FROM OLD.ministry_id
       AND NEW.ministry_id IS NOT NULL
       AND NOT public.ministry_is_current(NEW.ministry_id) THEN
        RAISE EXCEPTION 'Events cannot be moved to an archived ministry.'
            USING ERRCODE = 'P0001', HINT = 'event_ministry_archived';
    END IF;

    NEW.updated_at := CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "events_check_update"
    BEFORE UPDATE ON "events"
    FOR EACH ROW EXECUTE FUNCTION "events_check_update"();
