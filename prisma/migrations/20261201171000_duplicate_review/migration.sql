-- Duplicate review, database layer (plan increment DR1; DEC-017, DEC-120 to
-- DEC-123, CH-06 §6.4).
--
-- Possible duplicates are pairs of current memberships (pending, active or
-- inactive) of different people in the same organization unit whose names
-- match. Nothing merges automatically: a Membership Secretary decides "not the
-- same person", or proposes a merge that a different Secretary approves. All
-- writes go through the SECURITY DEFINER functions below; the application role
-- can only read reviews.

-- 1. Name matching (DEC-121). Case, common accents, spacing, hyphens,
--    apostrophes and full stops are ignored.
CREATE FUNCTION "app_name_key"(p_name text)
    RETURNS text
    LANGUAGE sql
    IMMUTABLE
    PARALLEL SAFE
    SET search_path = pg_catalog
AS $$
    SELECT btrim(regexp_replace(
        translate(lower(coalesce(p_name, '')),
            'àáâãäåāăąçćčďđèéêëēėęěìíîïīįıłñńňòóôõöøōőřśšşșťțùúûüūůűųýÿžźż',
            'aaaaaaaaacccddeeeeeeeeiiiiiiilnnnoooooooorssssttuuuuuuuuyyzzz'),
        '[[:space:].''’-]+', ' ', 'g'));
$$;

-- Given and family names equal in either order; middle names compatible
-- (either missing, equal, or one is the other's initial).
CREATE FUNCTION "app_person_names_match"(
    g1 text, m1 text, f1 text, g2 text, m2 text, f2 text)
    RETURNS boolean
    LANGUAGE sql
    IMMUTABLE
    PARALLEL SAFE
    SET search_path = pg_catalog, public
AS $$
    WITH k AS (
        SELECT public.app_name_key(g1) AS g1, public.app_name_key(m1) AS m1, public.app_name_key(f1) AS f1,
               public.app_name_key(g2) AS g2, public.app_name_key(m2) AS m2, public.app_name_key(f2) AS f2
    )
    SELECT k.g1 <> '' AND k.g2 <> ''
       AND (
            (k.g1 = k.g2 AND k.f1 = k.f2)
            OR (k.f1 <> '' AND k.g1 = k.f2 AND k.f1 = k.g2)
       )
       AND (
            k.m1 = '' OR k.m2 = '' OR k.m1 = k.m2
            OR (length(k.m1) = 1 AND left(k.m2, 1) = k.m1)
            OR (length(k.m2) = 1 AND left(k.m1, 1) = k.m2)
       )
    FROM k;
$$;

GRANT EXECUTE ON FUNCTION "app_name_key"(text) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_person_names_match"(text, text, text, text, text, text) TO church_erp_app;

-- 2. Reviews. One live review per pair (membership_a_id < membership_b_id);
--    CLOSED reviews (a membership stopped being current) do not block a new
--    one, NOT_DUPLICATE does, so a pair is never flagged again once decided.
CREATE TYPE "DuplicateReviewStatus" AS ENUM ('OPEN', 'MERGE_PROPOSED', 'MERGED', 'NOT_DUPLICATE', 'CLOSED');
CREATE TYPE "DuplicateReviewSource" AS ENUM ('ENTRY', 'REQUEST', 'SCAN');

CREATE TABLE "duplicate_reviews" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "membership_a_id" UUID NOT NULL,
    "membership_b_id" UUID NOT NULL,
    "status" "DuplicateReviewStatus" NOT NULL DEFAULT 'OPEN',
    "source" "DuplicateReviewSource" NOT NULL,
    "flagged_by_account_id" UUID,
    "flagged_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "keep_membership_id" UUID,
    "proposed_by_account_id" UUID,
    "proposed_at" TIMESTAMPTZ(6),
    "proposal_reason" TEXT,
    "decided_by_account_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_reason" TEXT,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "duplicate_reviews_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "duplicate_reviews_organization_fkey"
        FOREIGN KEY ("organization_id", "tenant_id") REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "duplicate_reviews_membership_a_fkey"
        FOREIGN KEY ("membership_a_id", "organization_id", "tenant_id")
        REFERENCES "memberships"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "duplicate_reviews_membership_b_fkey"
        FOREIGN KEY ("membership_b_id", "organization_id", "tenant_id")
        REFERENCES "memberships"("id", "organization_id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "duplicate_reviews_flagged_by_fkey"
        FOREIGN KEY ("flagged_by_account_id") REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "duplicate_reviews_proposed_by_fkey"
        FOREIGN KEY ("proposed_by_account_id") REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "duplicate_reviews_decided_by_fkey"
        FOREIGN KEY ("decided_by_account_id") REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "duplicate_reviews_pair_order" CHECK ("membership_a_id" < "membership_b_id"),
    CONSTRAINT "duplicate_reviews_keep_in_pair"
        CHECK ("keep_membership_id" IS NULL OR "keep_membership_id" IN ("membership_a_id", "membership_b_id")),
    CONSTRAINT "duplicate_reviews_reason_length" CHECK (
        ("proposal_reason" IS NULL OR length(btrim("proposal_reason")) BETWEEN 3 AND 500)
        AND ("decision_reason" IS NULL OR length(btrim("decision_reason")) BETWEEN 3 AND 500)
    ),
    -- Each status carries exactly the facts it needs.
    CONSTRAINT "duplicate_reviews_status_shape" CHECK (
        ("status" = 'OPEN'
            AND "keep_membership_id" IS NULL AND "proposed_at" IS NULL AND "proposal_reason" IS NULL
            AND "decided_at" IS NULL AND "decision_reason" IS NULL AND "closed_at" IS NULL)
        OR ("status" = 'MERGE_PROPOSED'
            AND "keep_membership_id" IS NOT NULL AND "proposed_at" IS NOT NULL AND "proposal_reason" IS NOT NULL
            AND "decided_at" IS NULL AND "decision_reason" IS NULL AND "closed_at" IS NULL)
        OR ("status" = 'MERGED'
            AND "keep_membership_id" IS NOT NULL AND "proposed_at" IS NOT NULL AND "proposal_reason" IS NOT NULL
            AND "decided_at" IS NOT NULL AND "closed_at" IS NULL)
        OR ("status" = 'NOT_DUPLICATE'
            AND "keep_membership_id" IS NULL AND "decided_at" IS NOT NULL AND "decision_reason" IS NOT NULL
            AND "closed_at" IS NULL)
        OR ("status" = 'CLOSED' AND "closed_at" IS NOT NULL AND "decided_at" IS NULL)
    )
);

CREATE UNIQUE INDEX "duplicate_reviews_live_pair_key"
    ON "duplicate_reviews"("membership_a_id", "membership_b_id") WHERE "status" <> 'CLOSED';
CREATE INDEX "duplicate_reviews_queue_idx"
    ON "duplicate_reviews"("tenant_id", "organization_id", "status", "flagged_at");
CREATE INDEX "duplicate_reviews_membership_b_idx"
    ON "duplicate_reviews"("membership_b_id");

ALTER TABLE "duplicate_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "duplicate_reviews" FORCE ROW LEVEL SECURITY;

-- DEC-122: Secretaries, Administrators and Auditors of the unit read reviews.
CREATE POLICY "duplicate_reviews_read"
    ON "duplicate_reviews" FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND COALESCE("app_current_organization_role"() IN (
            'MEMBERSHIP_SECRETARY', 'ORGANIZATION_ADMINISTRATOR', 'READ_ONLY_AUDITOR'
        ), false)
    );

CREATE POLICY "duplicate_reviews_definer"
    ON "duplicate_reviews" FOR ALL TO church_erp_migrator
    USING (current_setting('app.duplicate_action', true) = 'true')
    WITH CHECK (current_setting('app.duplicate_action', true) = 'true');

CREATE POLICY "duplicate_reviews_operator_provisioning"
    ON "duplicate_reviews" FOR ALL TO church_erp_migrator
    USING (current_setting('app.member_data_admin', true) = 'true')
    WITH CHECK (current_setting('app.member_data_admin', true) = 'true');

REVOKE ALL ON TABLE "duplicate_reviews" FROM church_erp_app;
GRANT SELECT ON TABLE "duplicate_reviews" TO church_erp_app;

-- 3. What the definer functions may touch, enabled only for the length of
--    one function call by app.duplicate_action.
CREATE POLICY "people_duplicate_action"
    ON "people" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.duplicate_action', true) = 'true');
CREATE POLICY "memberships_duplicate_action"
    ON "memberships" FOR ALL TO church_erp_migrator
    USING (current_setting('app.duplicate_action', true) = 'true')
    WITH CHECK (current_setting('app.duplicate_action', true) = 'true');
CREATE POLICY "account_person_links_duplicate_action"
    ON "account_person_links" FOR ALL TO church_erp_migrator
    USING (current_setting('app.duplicate_action', true) = 'true')
    WITH CHECK (current_setting('app.duplicate_action', true) = 'true');
CREATE POLICY "attendance_records_duplicate_action"
    ON "attendance_records" FOR ALL TO church_erp_migrator
    USING (current_setting('app.duplicate_action', true) = 'true')
    WITH CHECK (current_setting('app.duplicate_action', true) = 'true');
CREATE POLICY "ministry_participants_duplicate_action"
    ON "ministry_participants" FOR ALL TO church_erp_migrator
    USING (current_setting('app.duplicate_action', true) = 'true')
    WITH CHECK (current_setting('app.duplicate_action', true) = 'true');
CREATE POLICY "ministries_duplicate_action"
    ON "ministries" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.duplicate_action', true) = 'true');
CREATE POLICY "membership_history_duplicate_action"
    ON "membership_history" FOR INSERT TO church_erp_migrator
    WITH CHECK (current_setting('app.duplicate_action', true) = 'true');
CREATE POLICY "membership_transfers_duplicate_action"
    ON "membership_transfers" FOR SELECT TO church_erp_migrator
    USING (current_setting('app.duplicate_action', true) = 'true');

-- 4. Helpers (not callable by the application).
CREATE FUNCTION "app_duplicate_is_current"(p_status "MembershipStatus")
    RETURNS boolean
    LANGUAGE sql
    IMMUTABLE
    SET search_path = pg_catalog, public
AS $$
    SELECT p_status::text IN ('PENDING_VERIFICATION', 'PENDING_APPROVAL', 'ACTIVE', 'INACTIVE');
$$;

-- Starts a definer call: an organization context is required and, when
-- asked, the caller must be a Membership Secretary of that organization.
CREATE FUNCTION "app_duplicate_begin"(p_secretary_only boolean)
    RETURNS void
    LANGUAGE plpgsql
    VOLATILE
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NULLIF(current_setting('app.tenant_id', true), '') IS NULL
       OR NULLIF(current_setting('app.organization_id', true), '') IS NULL
       OR NULLIF(current_setting('app.user_account_id', true), '') IS NULL THEN
        RAISE EXCEPTION 'An organization context is required.' USING ERRCODE = '42501';
    END IF;
    IF p_secretary_only AND NOT public.app_current_account_is_membership_secretary() THEN
        RAISE EXCEPTION 'Only a Membership Secretary of this organization may review duplicates.'
            USING ERRCODE = '42501', HINT = 'duplicate_not_authorized';
    END IF;
    PERFORM set_config('app.duplicate_action', 'true', true);
END;
$$;

CREATE FUNCTION "app_duplicate_end"()
    RETURNS void
    LANGUAGE plpgsql
    VOLATILE
    SET search_path = pg_catalog
AS $$
BEGIN
    PERFORM set_config('app.duplicate_action', '', true);
END;
$$;

-- Inserts reviews for every current membership in the unit that matches the
-- given one (or, with p_membership_id NULL, for every matching pair).
CREATE FUNCTION "app_duplicate_insert_pairs"(p_membership_id uuid, p_source "DuplicateReviewSource")
    RETURNS integer
    LANGUAGE plpgsql
    VOLATILE
    SET search_path = pg_catalog, public
AS $$
DECLARE
    tenant uuid := NULLIF(current_setting('app.tenant_id', true), '')::uuid;
    organization uuid := NULLIF(current_setting('app.organization_id', true), '')::uuid;
    actor uuid := NULLIF(current_setting('app.user_account_id', true), '')::uuid;
    inserted integer;
BEGIN
    -- Serialize flagging per unit so concurrent flags cannot both insert.
    PERFORM pg_advisory_xact_lock(hashtextextended('duplicate-reviews:' || organization::text, 0));
    WITH current_members AS (
        SELECT m.id, m.person_id, p.given_name, p.middle_name, p.family_name
          FROM public.memberships AS m
          JOIN public.people AS p ON p.id = m.person_id AND p.tenant_id = m.tenant_id
         WHERE m.tenant_id = tenant AND m.organization_id = organization
           AND public.app_duplicate_is_current(m.status)
    ), pairs AS (
        SELECT DISTINCT least(x.id, y.id) AS a, greatest(x.id, y.id) AS b
          FROM current_members AS x
          JOIN current_members AS y
            ON x.id <> y.id AND x.person_id <> y.person_id
           AND public.app_person_names_match(x.given_name, x.middle_name, x.family_name,
                                             y.given_name, y.middle_name, y.family_name)
         WHERE p_membership_id IS NULL OR x.id = p_membership_id
    )
    INSERT INTO public.duplicate_reviews
        ("tenant_id", "organization_id", "membership_a_id", "membership_b_id", "source", "flagged_by_account_id")
    SELECT tenant, organization, pairs.a, pairs.b, p_source, actor
      FROM pairs
     WHERE NOT EXISTS (
        SELECT 1 FROM public.duplicate_reviews AS r
         WHERE r.membership_a_id = pairs.a AND r.membership_b_id = pairs.b AND r.status <> 'CLOSED'
     );
    GET DIAGNOSTICS inserted = ROW_COUNT;
    RETURN inserted;
END;
$$;

-- Why two records cannot be merged keeping p_keep, or NULL if they can
-- (DEC-123). The caller locks both memberships first when merging.
CREATE FUNCTION "app_duplicate_merge_problem"(p_keep uuid, p_other uuid)
    RETURNS text
    LANGUAGE plpgsql
    VOLATILE
    SET search_path = pg_catalog, public
AS $$
DECLARE
    keep_row public.memberships%ROWTYPE;
    other_row public.memberships%ROWTYPE;
BEGIN
    SELECT * INTO keep_row FROM public.memberships WHERE id = p_keep;
    SELECT * INTO other_row FROM public.memberships WHERE id = p_other;
    IF keep_row.id IS NULL OR other_row.id IS NULL
       OR NOT public.app_duplicate_is_current(keep_row.status)
       OR NOT public.app_duplicate_is_current(other_row.status) THEN
        RETURN 'duplicate_not_current';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.membership_transfers AS t
         WHERE t.membership_id IN (p_keep, p_other)
           AND t.status IN ('PENDING_SOURCE_APPROVAL', 'PENDING_RECEIVING_APPROVAL')
    ) THEN
        RETURN 'duplicate_transfer_in_progress';
    END IF;
    IF (SELECT count(*) FROM public.account_person_links AS l
         WHERE l.person_id IN (keep_row.person_id, other_row.person_id)) > 1 THEN
        RETURN 'duplicate_two_accounts';
    END IF;
    IF keep_row.status::text IN ('PENDING_VERIFICATION', 'PENDING_APPROVAL')
       AND other_row.status::text IN ('ACTIVE', 'INACTIVE') THEN
        RETURN 'duplicate_keep_approved';
    END IF;
    -- A sign-in link must not move away from a person who still belongs to
    -- another unit of the church (DEC-120: one unit at a time).
    IF EXISTS (SELECT 1 FROM public.account_person_links AS l WHERE l.person_id = other_row.person_id)
       AND EXISTS (
        SELECT 1 FROM public.memberships AS m
         WHERE m.person_id = other_row.person_id AND m.tenant_id = other_row.tenant_id
           AND m.id <> other_row.id AND public.app_duplicate_is_current(m.status)
       ) THEN
        RETURN 'duplicate_other_unit';
    END IF;
    RETURN NULL;
END;
$$;

CREATE FUNCTION "app_duplicate_raise"(p_problem text)
    RETURNS void
    LANGUAGE plpgsql
    SET search_path = pg_catalog
AS $$
BEGIN
    IF p_problem IS NOT NULL THEN
        RAISE EXCEPTION 'These records cannot be merged (%).', p_problem
            USING ERRCODE = 'P0001', HINT = p_problem;
    END IF;
END;
$$;

-- Loads and locks a review of the selected organization in the given status.
CREATE FUNCTION "app_duplicate_lock_review"(p_review uuid, p_status "DuplicateReviewStatus")
    RETURNS public.duplicate_reviews
    LANGUAGE plpgsql
    VOLATILE
    SET search_path = pg_catalog, public
AS $$
DECLARE
    review public.duplicate_reviews%ROWTYPE;
BEGIN
    SELECT * INTO review FROM public.duplicate_reviews
     WHERE id = p_review
       AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
       AND organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
     FOR UPDATE;
    IF review.id IS NULL THEN
        RAISE EXCEPTION 'The review was not found.' USING ERRCODE = 'P0002', HINT = 'duplicate_review_not_found';
    END IF;
    IF review.status <> p_status THEN
        RAISE EXCEPTION 'The review is % and cannot change this way.', review.status
            USING ERRCODE = 'P0001', HINT = 'duplicate_review_state';
    END IF;
    RETURN review;
END;
$$;

-- 5. Entry points for the application (DEC-121 to DEC-123).

-- Flag a newly added or requested membership. A Secretary may flag any
-- membership of the unit; a member only their own request.
CREATE FUNCTION "app_duplicate_flag"(p_membership_id uuid, p_source "DuplicateReviewSource")
    RETURNS integer
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result integer;
    allowed boolean;
BEGIN
    IF p_source NOT IN ('ENTRY', 'REQUEST') THEN
        RAISE EXCEPTION 'Use the scan for existing records.' USING ERRCODE = '22023';
    END IF;
    PERFORM public.app_duplicate_begin(false);
    SELECT public.app_current_account_is_membership_secretary()
        OR EXISTS (
            SELECT 1 FROM public.memberships AS m
             WHERE m.id = p_membership_id
               AND m.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
               AND m.organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
               AND m.requested_by_account_id = NULLIF(current_setting('app.user_account_id', true), '')::uuid
        )
      INTO allowed;
    IF NOT allowed THEN
        RAISE EXCEPTION 'Only a Membership Secretary or the requester may flag this record.'
            USING ERRCODE = '42501', HINT = 'duplicate_not_authorized';
    END IF;
    result := public.app_duplicate_insert_pairs(p_membership_id, p_source);
    PERFORM public.app_duplicate_end();
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM public.app_duplicate_end();
    RAISE;
END;
$$;

-- Flag every matching pair among the unit's current records.
CREATE FUNCTION "app_duplicate_scan"()
    RETURNS integer
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result integer;
BEGIN
    PERFORM public.app_duplicate_begin(true);
    result := public.app_duplicate_insert_pairs(NULL, 'SCAN');
    PERFORM public.app_duplicate_end();
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM public.app_duplicate_end();
    RAISE;
END;
$$;

-- Current memberships of the unit whose names match (the warning before a
-- Secretary adds a member).
CREATE FUNCTION "app_duplicate_matches"(p_given text, p_middle text, p_family text)
    RETURNS SETOF uuid
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM public.app_duplicate_begin(true);
    RETURN QUERY
    SELECT m.id
      FROM public.memberships AS m
      JOIN public.people AS p ON p.id = m.person_id AND p.tenant_id = m.tenant_id
     WHERE m.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
       AND m.organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid
       AND public.app_duplicate_is_current(m.status)
       AND public.app_person_names_match(p_given, p_middle, p_family, p.given_name, p.middle_name, p.family_name)
     ORDER BY m.created_at
     LIMIT 10;
    PERFORM public.app_duplicate_end();
EXCEPTION WHEN OTHERS THEN
    PERFORM public.app_duplicate_end();
    RAISE;
END;
$$;

CREATE FUNCTION "app_duplicate_not_same"(p_review uuid, p_reason text)
    RETURNS void
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM public.app_duplicate_begin(true);
    PERFORM public.app_duplicate_lock_review(p_review, 'OPEN');
    UPDATE public.duplicate_reviews
       SET status = 'NOT_DUPLICATE',
           decided_by_account_id = NULLIF(current_setting('app.user_account_id', true), '')::uuid,
           decided_at = CURRENT_TIMESTAMP,
           decision_reason = btrim(p_reason)
     WHERE id = p_review;
    PERFORM public.app_duplicate_end();
EXCEPTION WHEN OTHERS THEN
    PERFORM public.app_duplicate_end();
    RAISE;
END;
$$;

CREATE FUNCTION "app_duplicate_propose_merge"(p_review uuid, p_keep uuid, p_reason text)
    RETURNS void
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    review public.duplicate_reviews%ROWTYPE;
    other uuid;
BEGIN
    PERFORM public.app_duplicate_begin(true);
    review := public.app_duplicate_lock_review(p_review, 'OPEN');
    IF p_keep IS NULL OR p_keep NOT IN (review.membership_a_id, review.membership_b_id) THEN
        RAISE EXCEPTION 'Choose one of the two records to keep.' USING ERRCODE = '22023', HINT = 'duplicate_keep_invalid';
    END IF;
    other := CASE WHEN p_keep = review.membership_a_id THEN review.membership_b_id ELSE review.membership_a_id END;
    PERFORM public.app_duplicate_raise(public.app_duplicate_merge_problem(p_keep, other));
    UPDATE public.duplicate_reviews
       SET status = 'MERGE_PROPOSED',
           keep_membership_id = p_keep,
           proposed_by_account_id = NULLIF(current_setting('app.user_account_id', true), '')::uuid,
           proposed_at = CURRENT_TIMESTAMP,
           proposal_reason = btrim(p_reason)
     WHERE id = p_review;
    PERFORM public.app_duplicate_end();
EXCEPTION WHEN OTHERS THEN
    PERFORM public.app_duplicate_end();
    RAISE;
END;
$$;

-- Any Secretary may decline a proposal (the proposer withdraws it this way);
-- the review reopens.
CREATE FUNCTION "app_duplicate_decline_merge"(p_review uuid)
    RETURNS void
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM public.app_duplicate_begin(true);
    PERFORM public.app_duplicate_lock_review(p_review, 'MERGE_PROPOSED');
    UPDATE public.duplicate_reviews
       SET status = 'OPEN', keep_membership_id = NULL, proposed_by_account_id = NULL,
           proposed_at = NULL, proposal_reason = NULL
     WHERE id = p_review;
    PERFORM public.app_duplicate_end();
EXCEPTION WHEN OTHERS THEN
    PERFORM public.app_duplicate_end();
    RAISE;
END;
$$;

-- Approves a proposed merge (DEC-123). Returns what moved.
CREATE FUNCTION "app_duplicate_merge"(p_review uuid)
    RETURNS jsonb
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    actor uuid := NULLIF(current_setting('app.user_account_id', true), '')::uuid;
    review public.duplicate_reviews%ROWTYPE;
    keep_row public.memberships%ROWTYPE;
    other_row public.memberships%ROWTYPE;
    moved_attendance integer := 0;
    moved_ministries integer := 0;
    moved_number boolean := false;
    moved_link boolean := false;
BEGIN
    PERFORM public.app_duplicate_begin(true);
    review := public.app_duplicate_lock_review(p_review, 'MERGE_PROPOSED');
    IF review.proposed_by_account_id IS NOT DISTINCT FROM actor THEN
        RAISE EXCEPTION 'A different Membership Secretary must approve the merge.'
            USING ERRCODE = 'P0001', HINT = 'duplicate_self_approval';
    END IF;

    -- Lock both memberships (in a fixed order) and their ministry places, then
    -- check again: either may have changed since the proposal.
    PERFORM 1 FROM public.memberships
     WHERE id IN (review.membership_a_id, review.membership_b_id) ORDER BY id FOR UPDATE;
    PERFORM public.ministry_lock_membership(least(review.membership_a_id, review.membership_b_id));
    PERFORM public.ministry_lock_membership(greatest(review.membership_a_id, review.membership_b_id));
    SELECT * INTO keep_row FROM public.memberships WHERE id = review.keep_membership_id;
    SELECT * INTO other_row FROM public.memberships
     WHERE id = CASE WHEN review.keep_membership_id = review.membership_a_id
                     THEN review.membership_b_id ELSE review.membership_a_id END;
    PERFORM public.app_duplicate_raise(public.app_duplicate_merge_problem(keep_row.id, other_row.id));

    UPDATE public.duplicate_reviews
       SET status = 'MERGED', decided_by_account_id = actor, decided_at = CURRENT_TIMESTAMP
     WHERE id = review.id;

    IF keep_row.status::text IN ('ACTIVE', 'INACTIVE') THEN
        -- Attendance marks, unless the kept record was marked for that gathering.
        UPDATE public.attendance_records AS r
           SET membership_id = keep_row.id
         WHERE r.membership_id = other_row.id
           AND NOT EXISTS (
            SELECT 1 FROM public.attendance_records AS k
             WHERE k.session_id = r.session_id AND k.membership_id = keep_row.id
           );
        GET DIAGNOSTICS moved_attendance = ROW_COUNT;

        -- Current places in current ministries the kept member is not in.
        INSERT INTO public.ministry_participants
            ("id", "tenant_id", "organization_id", "ministry_id", "membership_id", "added_by_account_id")
        SELECT gen_random_uuid(), p.tenant_id, p.organization_id, p.ministry_id, keep_row.id, actor
          FROM public.ministry_participants AS p
          JOIN public.ministries AS mi ON mi.id = p.ministry_id
         WHERE p.membership_id = other_row.id AND p.removed_at IS NULL AND mi.archived_at IS NULL
           AND NOT EXISTS (
            SELECT 1 FROM public.ministry_participants AS k
             WHERE k.ministry_id = p.ministry_id AND k.membership_id = keep_row.id AND k.removed_at IS NULL
           );
        GET DIAGNOSTICS moved_ministries = ROW_COUNT;
    END IF;

    -- The membership that goes ends as MERGED; its own ministry places end
    -- through the existing membership trigger, its other reviews close.
    UPDATE public.memberships
       SET status = 'MERGED', ended_at = CURRENT_TIMESTAMP,
           membership_number = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE id = other_row.id;

    IF keep_row.membership_number IS NULL AND other_row.membership_number IS NOT NULL THEN
        UPDATE public.memberships
           SET membership_number = other_row.membership_number, updated_at = CURRENT_TIMESTAMP
         WHERE id = keep_row.id;
        moved_number := true;
    END IF;

    IF EXISTS (SELECT 1 FROM public.account_person_links WHERE person_id = other_row.person_id) THEN
        UPDATE public.account_person_links SET person_id = keep_row.person_id
         WHERE person_id = other_row.person_id;
        moved_link := true;
    END IF;

    INSERT INTO public.membership_history
        ("id", "tenant_id", "organization_id", "membership_id", "event", "from_status", "to_status",
         "changes", "reason", "actor_account_id")
    VALUES
        (gen_random_uuid(), other_row.tenant_id, other_row.organization_id, other_row.id,
         'STATUS_CHANGED', other_row.status, 'MERGED',
         jsonb_build_object('mergedInto', keep_row.id, 'reviewId', review.id,
                            'membershipNumber', other_row.membership_number),
         review.proposal_reason, actor),
        (gen_random_uuid(), keep_row.tenant_id, keep_row.organization_id, keep_row.id,
         'MERGED', NULL, NULL,
         jsonb_build_object('mergedFrom', other_row.id, 'reviewId', review.id,
                            'attendanceMarks', moved_attendance, 'ministryPlaces', moved_ministries,
                            'membershipNumber', moved_number, 'signInLink', moved_link),
         review.proposal_reason, actor);

    PERFORM public.app_duplicate_end();
    RETURN jsonb_build_object(
        'keptMembershipId', keep_row.id, 'mergedMembershipId', other_row.id,
        'attendanceMarks', moved_attendance, 'ministryPlaces', moved_ministries,
        'membershipNumber', moved_number, 'signInLink', moved_link);
EXCEPTION WHEN OTHERS THEN
    PERFORM public.app_duplicate_end();
    RAISE;
END;
$$;

-- 6. A membership that stops being current any other way (terminated,
--    rejected, transferred) closes its open reviews; a merged one closes its
--    other reviews. Restores the caller's purpose flag afterwards.
CREATE FUNCTION "memberships_close_duplicate_reviews"()
    RETURNS trigger
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    previous text := coalesce(current_setting('app.duplicate_action', true), '');
BEGIN
    IF public.app_duplicate_is_current(OLD.status) AND NOT public.app_duplicate_is_current(NEW.status) THEN
        PERFORM set_config('app.duplicate_action', 'true', true);
        UPDATE public.duplicate_reviews
           SET status = 'CLOSED', closed_at = CURRENT_TIMESTAMP,
               keep_membership_id = NULL, proposed_at = NULL, proposal_reason = NULL,
               proposed_by_account_id = NULL
         WHERE (membership_a_id = NEW.id OR membership_b_id = NEW.id)
           AND status IN ('OPEN', 'MERGE_PROPOSED');
        PERFORM set_config('app.duplicate_action', previous, true);
    END IF;
    RETURN NEW;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.duplicate_action', previous, true);
    RAISE;
END;
$$;

CREATE TRIGGER "memberships_close_duplicate_reviews"
    AFTER UPDATE OF "status" ON "memberships"
    FOR EACH ROW EXECUTE FUNCTION "memberships_close_duplicate_reviews"();

REVOKE ALL ON FUNCTION "memberships_close_duplicate_reviews"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_is_current"("MembershipStatus") FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_begin"(boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_end"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_insert_pairs"(uuid, "DuplicateReviewSource") FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_merge_problem"(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_raise"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_lock_review"(uuid, "DuplicateReviewStatus") FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_flag"(uuid, "DuplicateReviewSource") FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_scan"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_matches"(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_not_same"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_propose_merge"(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_decline_merge"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_duplicate_merge"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_duplicate_flag"(uuid, "DuplicateReviewSource") TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_duplicate_scan"() TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_duplicate_matches"(text, text, text) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_duplicate_not_same"(uuid, text) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_duplicate_propose_merge"(uuid, uuid, text) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_duplicate_decline_merge"(uuid) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_duplicate_merge"(uuid) TO church_erp_app;

-- 7. Merged memberships are closed to corrections, like transferred and
--    rejected ones (the status trigger already allows no change out of MERGED).
ALTER POLICY "memberships_secretary_lifecycle_update" ON "memberships"
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "status" NOT IN ('TRANSFERRED', 'REJECTED', 'MERGED')
        AND current_setting('app.member_record_action', true) = 'true'
        AND "app_current_account_is_membership_secretary"()
    );
ALTER POLICY "people_secretary_correction_update" ON "people"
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
              AND "memberships"."status" NOT IN ('TRANSFERRED', 'REJECTED', 'MERGED')
        )
    );
