-- Communications, database layer (plan increment CM1; DEC-116 to DEC-119).
--
-- Announcements (church, one ministry, or staff), in-app notifications read
-- only by their recipient, per-account email preferences, and an email outbox
-- that sends one message per recipient, once, with bounded attempts.
-- Application authorization remains mandatory; these rules are defence in depth.

-- 1. Announcements ------------------------------------------------------------
CREATE TYPE "AnnouncementAudience" AS ENUM ('CHURCH', 'MINISTRY', 'STAFF');
CREATE TYPE "AnnouncementStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'WITHDRAWN');

CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" "AnnouncementAudience" NOT NULL DEFAULT 'CHURCH',
    "ministry_id" UUID,
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
    "email_requested" BOOLEAN NOT NULL DEFAULT false,
    "created_by_account_id" UUID,
    "published_at" TIMESTAMPTZ(6),
    "published_by_account_id" UUID,
    "withdrawn_at" TIMESTAMPTZ(6),
    "withdrawn_by_account_id" UUID,
    "withdraw_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "announcements_organization_tenant_fkey"
        FOREIGN KEY ("organization_id", "tenant_id") REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "announcements_ministry_fkey"
        FOREIGN KEY ("ministry_id", "organization_id", "tenant_id")
        REFERENCES "ministries"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "announcements_created_by_fkey"
        FOREIGN KEY ("created_by_account_id") REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "announcements_published_by_fkey"
        FOREIGN KEY ("published_by_account_id") REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "announcements_withdrawn_by_fkey"
        FOREIGN KEY ("withdrawn_by_account_id") REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "announcements_title_check" CHECK (length(btrim("title")) BETWEEN 2 AND 150),
    CONSTRAINT "announcements_body_check" CHECK (length(btrim("body")) BETWEEN 1 AND 10000),
    CONSTRAINT "announcements_audience_check" CHECK (("audience" = 'MINISTRY') = ("ministry_id" IS NOT NULL)),
    CONSTRAINT "announcements_status_shape_check"
        CHECK (
            ("status" = 'DRAFT' AND "published_at" IS NULL AND "published_by_account_id" IS NULL
                AND "withdrawn_at" IS NULL AND "withdrawn_by_account_id" IS NULL AND "withdraw_reason" IS NULL)
            OR ("status" = 'PUBLISHED' AND "published_at" IS NOT NULL
                AND "withdrawn_at" IS NULL AND "withdrawn_by_account_id" IS NULL AND "withdraw_reason" IS NULL)
            OR ("status" = 'WITHDRAWN' AND "withdrawn_at" IS NOT NULL
                AND "withdraw_reason" IS NOT NULL AND length(btrim("withdraw_reason")) BETWEEN 3 AND 500)
        )
);

CREATE INDEX "announcements_org_published_idx" ON "announcements"("tenant_id", "organization_id", "published_at");
CREATE INDEX "announcements_ministry_idx" ON "announcements"("tenant_id", "ministry_id");

-- Does the caller hold a current staff assignment (any role but MEMBER) here?
CREATE FUNCTION "app_current_account_is_staff"()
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
        WHERE a.user_account_id = NULLIF(current_setting('app.user_account_id', true), '')::uuid
          AND a.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND a.organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
          AND a.revoked_at IS NULL
          AND a.role <> 'MEMBER'
    ) INTO result;
    PERFORM set_config('app.authority_check', '', true);
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_current_account_is_staff"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_current_account_is_staff"() TO church_erp_app;

ALTER TABLE "announcements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "announcements" FORCE ROW LEVEL SECURITY;

-- DEC-116: organization-wide readers see every announcement; a ministry's
-- leaders see its announcements; the audience sees published ones only (a
-- withdrawn announcement is retracted from them).
CREATE POLICY "announcements_read"
    ON "announcements" FOR SELECT TO church_erp_app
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
                "status" = 'PUBLISHED'
                AND (
                    ("audience" = 'CHURCH' AND "app_current_account_belongs_to_organization"())
                    OR ("audience" = 'MINISTRY' AND "app_current_account_participates_in_ministry"("ministry_id"))
                    OR ("audience" = 'STAFF' AND "app_current_account_is_staff"())
                )
            )
        )
    );

CREATE POLICY "announcements_create"
    ON "announcements" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "created_by_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "status" = 'DRAFT'
        AND current_setting('app.announcement_action', true) = 'true'
        AND (
            COALESCE("app_current_organization_role"() IN (
                'ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'COMMUNICATIONS_OFFICER'
            ), false)
            OR ("audience" = 'MINISTRY' AND "app_current_account_leads_ministry"("ministry_id"))
        )
    );

CREATE POLICY "announcements_update"
    ON "announcements" FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.announcement_action', true) = 'true'
        AND (
            COALESCE("app_current_organization_role"() IN (
                'ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'COMMUNICATIONS_OFFICER'
            ), false)
            OR ("audience" = 'MINISTRY' AND "app_current_account_leads_ministry"("ministry_id"))
        )
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.announcement_action', true) = 'true'
        AND (
            COALESCE("app_current_organization_role"() IN (
                'ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER', 'COMMUNICATIONS_OFFICER'
            ), false)
            OR ("audience" = 'MINISTRY' AND "app_current_account_leads_ministry"("ministry_id"))
        )
    );

CREATE POLICY "announcements_operator_provisioning"
    ON "announcements" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

REVOKE ALL ON TABLE "announcements" FROM church_erp_app;
GRANT SELECT, INSERT ON TABLE "announcements" TO church_erp_app;
GRANT UPDATE (
    "title", "body", "audience", "ministry_id", "status", "email_requested",
    "published_at", "published_by_account_id", "withdrawn_at", "withdrawn_by_account_id",
    "withdraw_reason", "updated_at"
) ON TABLE "announcements" TO church_erp_app;

CREATE FUNCTION "announcements_check_insert"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF current_user = 'church_erp_migrator' THEN
        RETURN NEW;
    END IF;
    IF NEW.ministry_id IS NOT NULL AND NOT public.ministry_is_current(NEW.ministry_id) THEN
        RAISE EXCEPTION 'Announcements cannot be written for an archived ministry.'
            USING ERRCODE = 'P0001', HINT = 'announcement_ministry_archived';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "announcements_check_insert"
    BEFORE INSERT ON "announcements"
    FOR EACH ROW EXECUTE FUNCTION "announcements_check_insert"();

-- Draft -> Published -> Withdrawn; publication facts set here; content and
-- the email choice are fixed once published; withdrawal is final.
CREATE FUNCTION "announcements_check_update"()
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
    IF OLD.status = 'WITHDRAWN' THEN
        RAISE EXCEPTION 'A withdrawn announcement cannot be changed.'
            USING ERRCODE = 'P0001', HINT = 'announcement_withdrawn';
    END IF;
    IF OLD.status = 'PUBLISHED' AND NEW.status = 'DRAFT' THEN
        RAISE EXCEPTION 'A published announcement cannot return to draft; withdraw it instead.'
            USING ERRCODE = 'P0001', HINT = 'announcement_unpublish';
    END IF;
    IF OLD.status = 'PUBLISHED' AND (
        NEW.title IS DISTINCT FROM OLD.title OR NEW.body IS DISTINCT FROM OLD.body
        OR NEW.audience IS DISTINCT FROM OLD.audience OR NEW.ministry_id IS DISTINCT FROM OLD.ministry_id
        OR NEW.email_requested IS DISTINCT FROM OLD.email_requested
    ) THEN
        RAISE EXCEPTION 'A published announcement has been delivered and cannot be edited; withdraw it and publish a new one.'
            USING ERRCODE = 'P0001', HINT = 'announcement_published';
    END IF;

    IF NEW.status = 'PUBLISHED' AND OLD.status = 'DRAFT' THEN
        NEW.published_at := CURRENT_TIMESTAMP;
        NEW.published_by_account_id := actor;
    ELSE
        NEW.published_at := OLD.published_at;
        NEW.published_by_account_id := OLD.published_by_account_id;
    END IF;
    IF NEW.status = 'WITHDRAWN' THEN
        NEW.withdrawn_at := CURRENT_TIMESTAMP;
        NEW.withdrawn_by_account_id := actor;
    ELSE
        NEW.withdrawn_at := NULL;
        NEW.withdrawn_by_account_id := NULL;
        NEW.withdraw_reason := NULL;
    END IF;
    IF NEW.ministry_id IS DISTINCT FROM OLD.ministry_id AND NEW.ministry_id IS NOT NULL
       AND NOT public.ministry_is_current(NEW.ministry_id) THEN
        RAISE EXCEPTION 'Announcements cannot be moved to an archived ministry.'
            USING ERRCODE = 'P0001', HINT = 'announcement_ministry_archived';
    END IF;
    NEW.updated_at := CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "announcements_check_update"
    BEFORE UPDATE ON "announcements"
    FOR EACH ROW EXECUTE FUNCTION "announcements_check_update"();

-- 2. Notifications --------------------------------------------------------------
CREATE TYPE "NotificationCategory" AS ENUM (
    'ANNOUNCEMENT', 'EVENT', 'MEMBERSHIP', 'TRANSFER', 'WORK_QUEUE', 'ROLE', 'MINISTRY'
);

CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient_account_id" UUID NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "dedupe_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ(6),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notifications_organization_tenant_fkey"
        FOREIGN KEY ("organization_id", "tenant_id") REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "notifications_recipient_fkey"
        FOREIGN KEY ("recipient_account_id") REFERENCES "user_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "notifications_title_check" CHECK (length(btrim("title")) BETWEEN 1 AND 200),
    CONSTRAINT "notifications_body_check" CHECK ("body" IS NULL OR length("body") <= 1000),
    -- Links stay inside the workspace.
    CONSTRAINT "notifications_link_check" CHECK ("link" IS NULL OR ("link" ~ '^/app(/[A-Za-z0-9._~-]+)*/?$' AND length("link") <= 300)),
    CONSTRAINT "notifications_dedupe_key_check" CHECK (length("dedupe_key") BETWEEN 1 AND 200)
);

-- One notification per cause and recipient (DEC-118): retries are no-ops.
CREATE UNIQUE INDEX "notifications_recipient_dedupe_key" ON "notifications"("recipient_account_id", "dedupe_key");
CREATE INDEX "notifications_recipient_created_idx" ON "notifications"("recipient_account_id", "created_at" DESC);
CREATE INDEX "notifications_recipient_unread_idx" ON "notifications"("recipient_account_id") WHERE "read_at" IS NULL;

-- Is this account connected to the transaction's organization at all (a
-- current or past assignment, or a membership through its person link)? A
-- notification may tell someone their role or membership just ended.
CREATE FUNCTION "app_account_connected_to_organization"(p_account_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result boolean;
    tenant uuid := NULLIF(current_setting('app.tenant_id', true), '')::uuid;
    organization uuid := NULLIF(current_setting('app.organization_id', true), '')::uuid;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT EXISTS (
        SELECT 1 FROM public.organization_assignments AS a
        WHERE a.user_account_id = p_account_id AND a.tenant_id = tenant AND a.organization_id = organization
    ) OR EXISTS (
        SELECT 1 FROM public.account_person_links AS l
        JOIN public.memberships AS m ON m.person_id = l.person_id AND m.tenant_id = l.tenant_id
        WHERE l.user_account_id = p_account_id AND m.tenant_id = tenant AND m.organization_id = organization
    ) INTO result;
    PERFORM set_config('app.authority_check', '', true);
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_account_connected_to_organization"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_account_connected_to_organization"(uuid) TO church_erp_app;

ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" FORCE ROW LEVEL SECURITY;

-- Only the recipient reads and marks their notifications, whichever
-- organization they came from (the inbox needs no organization context).
CREATE POLICY "notifications_own_read"
    ON "notifications" FOR SELECT TO church_erp_app
    USING ("recipient_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid);

CREATE POLICY "notifications_own_mark_read"
    ON "notifications" FOR UPDATE TO church_erp_app
    USING ("recipient_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid)
    WITH CHECK ("recipient_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid);

-- Created by the API, in the organization the cause belongs to, only for
-- someone connected to it, with the purpose flag.
CREATE POLICY "notifications_create"
    ON "notifications" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.notification_action', true) = 'true'
        AND "read_at" IS NULL
        AND "app_account_connected_to_organization"("recipient_account_id")
    );

CREATE POLICY "notifications_operator_provisioning"
    ON "notifications" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

REVOKE ALL ON TABLE "notifications" FROM church_erp_app;
GRANT SELECT, INSERT ON TABLE "notifications" TO church_erp_app;
GRANT UPDATE ("read_at") ON TABLE "notifications" TO church_erp_app;

-- 3. Email preferences (DEC-119) ---------------------------------------------------
CREATE TABLE "email_preferences" (
    "user_account_id" UUID NOT NULL,
    "announcement_emails" BOOLEAN NOT NULL DEFAULT true,
    "event_emails" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_preferences_pkey" PRIMARY KEY ("user_account_id"),
    CONSTRAINT "email_preferences_account_fkey"
        FOREIGN KEY ("user_account_id") REFERENCES "user_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "email_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_preferences" FORCE ROW LEVEL SECURITY;

CREATE POLICY "email_preferences_own"
    ON "email_preferences" FOR ALL TO church_erp_app
    USING ("user_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid)
    WITH CHECK ("user_account_id" = NULLIF(current_setting('app.user_account_id', true), '')::uuid);

CREATE POLICY "email_preferences_authority_check"
    ON "email_preferences" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.authority_check', true) = 'true');

CREATE POLICY "email_preferences_operator_provisioning"
    ON "email_preferences" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

REVOKE ALL ON TABLE "email_preferences" FROM church_erp_app;
GRANT SELECT, INSERT, UPDATE ON TABLE "email_preferences" TO church_erp_app;

-- 4. Email outbox (DEC-117) --------------------------------------------------------
CREATE TYPE "EmailCategory" AS ENUM ('ANNOUNCEMENT', 'EVENT');
CREATE TYPE "EmailStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

CREATE TABLE "email_outbox" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient_account_id" UUID NOT NULL,
    "category" "EmailCategory" NOT NULL,
    "subject" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "status" "EmailStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),

    CONSTRAINT "email_outbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "email_outbox_organization_tenant_fkey"
        FOREIGN KEY ("organization_id", "tenant_id") REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "email_outbox_recipient_fkey"
        FOREIGN KEY ("recipient_account_id") REFERENCES "user_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "email_outbox_subject_check" CHECK (length(btrim("subject")) BETWEEN 1 AND 200),
    CONSTRAINT "email_outbox_body_check" CHECK (length("body_text") BETWEEN 1 AND 20000),
    CONSTRAINT "email_outbox_attempts_check" CHECK ("attempts" BETWEEN 0 AND 5),
    CONSTRAINT "email_outbox_last_error_check" CHECK ("last_error" IS NULL OR length("last_error") <= 500),
    CONSTRAINT "email_outbox_idempotency_key_check" CHECK (length("idempotency_key") BETWEEN 1 AND 200)
);

-- The same message to the same person is queued once (DEC-117).
CREATE UNIQUE INDEX "email_outbox_idempotency_key" ON "email_outbox"("idempotency_key");
CREATE INDEX "email_outbox_due_idx" ON "email_outbox"("next_attempt_at") WHERE "status" = 'PENDING';

ALTER TABLE "email_outbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_outbox" FORCE ROW LEVEL SECURITY;

-- Queued by the API in the organization's context, only for someone
-- connected to it, as pending with no attempts. The application cannot read
-- or change queued mail directly; the worker uses the functions below.
CREATE POLICY "email_outbox_enqueue"
    ON "email_outbox" FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.notification_action', true) = 'true'
        AND "status" = 'PENDING' AND "attempts" = 0 AND "sent_at" IS NULL AND "last_error" IS NULL
        AND "app_account_connected_to_organization"("recipient_account_id")
    );

CREATE POLICY "email_outbox_worker"
    ON "email_outbox" FOR ALL TO church_erp_migrator
    USING (current_setting('app.email_worker', true) = 'true')
    WITH CHECK (current_setting('app.email_worker', true) = 'true');

CREATE POLICY "email_outbox_operator_provisioning"
    ON "email_outbox" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

REVOKE ALL ON TABLE "email_outbox" FROM church_erp_app;
GRANT INSERT ON TABLE "email_outbox" TO church_erp_app;

-- Claims up to p_limit due messages for one worker pass: rows are locked with
-- SKIP LOCKED so concurrent workers never take the same message, the attempt
-- is counted before sending, and the next try is pushed back exponentially.
-- A message whose recipient turned that category off is marked SKIPPED.
CREATE FUNCTION "email_outbox_claim"(p_limit integer)
    RETURNS TABLE (
        "id" uuid, "email" text, "subject" text, "body_text" text, "attempts" integer
    )
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM set_config('app.email_worker', 'true', true);
    PERFORM set_config('app.authority_check', 'true', true);

    UPDATE public.email_outbox AS o
       SET status = 'SKIPPED', next_attempt_at = CURRENT_TIMESTAMP
      FROM public.email_preferences AS p
     WHERE o.status = 'PENDING'
       AND p.user_account_id = o.recipient_account_id
       AND ((o.category = 'ANNOUNCEMENT' AND NOT p.announcement_emails)
         OR (o.category = 'EVENT' AND NOT p.event_emails));

    -- A worker that stopped after its fifth claim leaves a message pending
    -- with no attempts left: give up on it rather than exceed the limit.
    UPDATE public.email_outbox AS o
       SET status = 'FAILED', last_error = coalesce(o.last_error, 'Gave up after 5 attempts')
     WHERE o.status = 'PENDING' AND o.attempts >= 5 AND o.next_attempt_at <= CURRENT_TIMESTAMP;

    RETURN QUERY
    WITH due AS (
        SELECT o.id
          FROM public.email_outbox AS o
         WHERE o.status = 'PENDING' AND o.attempts < 5 AND o.next_attempt_at <= CURRENT_TIMESTAMP
         ORDER BY o.next_attempt_at
         LIMIT LEAST(GREATEST(p_limit, 1), 100)
         FOR UPDATE SKIP LOCKED
    ),
    claimed AS (
        UPDATE public.email_outbox AS o
           SET attempts = o.attempts + 1,
               next_attempt_at = CURRENT_TIMESTAMP + make_interval(mins => (2 ^ o.attempts)::integer * 5)
          FROM due
         WHERE o.id = due.id
        RETURNING o.id, o.recipient_account_id, o.subject, o.body_text, o.attempts
    )
    SELECT c.id, a.email, c.subject, c.body_text, c.attempts
      FROM claimed AS c
      JOIN public.user_accounts AS a ON a.id = c.recipient_account_id
     WHERE a.status = 'ACTIVE' AND a.email_verified_at IS NOT NULL;

    PERFORM set_config('app.email_worker', '', true);
    PERFORM set_config('app.authority_check', '', true);
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.email_worker', '', true);
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

-- Records the outcome of one send. After the fifth failed attempt the message
-- is FAILED for good; the error text is bounded and holds no address.
CREATE FUNCTION "email_outbox_complete"(p_id uuid, p_sent boolean, p_error text)
    RETURNS void
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM set_config('app.email_worker', 'true', true);
    IF p_sent THEN
        UPDATE public.email_outbox
           SET status = 'SENT', sent_at = CURRENT_TIMESTAMP, last_error = NULL
         WHERE id = p_id AND status = 'PENDING';
    ELSE
        UPDATE public.email_outbox
           SET status = CASE WHEN attempts >= 5 THEN 'FAILED'::"EmailStatus" ELSE 'PENDING'::"EmailStatus" END,
               last_error = left(coalesce(p_error, 'Unknown error'), 500)
         WHERE id = p_id AND status = 'PENDING';
    END IF;
    PERFORM set_config('app.email_worker', '', true);
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.email_worker', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "email_outbox_claim"(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION "email_outbox_complete"(uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "email_outbox_claim"(integer) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "email_outbox_complete"(uuid, boolean, text) TO church_erp_app;
