-- Notification recipients (plan increment CM2; DEC-117, DEC-118).
--
-- The API notifies people the acting user cannot see directly (members'
-- accounts sit behind their own account-person links; other staff's
-- assignments are not readable by most roles). These definer functions
-- answer only for the organization already selected for the transaction and
-- return account ids, never addresses or names.

-- Who an audience reaches. CHURCH: current staff and members with a current
-- membership; MINISTRY: the ministry's current participants and leaders;
-- STAFF: current staff (any role but MEMBER); SECRETARIES: current
-- Membership Secretaries (work queues).
CREATE FUNCTION "app_notification_recipients"(p_kind text, p_ministry_id uuid)
    RETURNS SETOF uuid
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    tenant uuid := NULLIF(current_setting('app.tenant_id', true), '')::uuid;
    organization uuid := NULLIF(current_setting('app.organization_id', true), '')::uuid;
BEGIN
    IF tenant IS NULL OR organization IS NULL THEN
        RAISE EXCEPTION 'An organization context is required.' USING ERRCODE = '42501';
    END IF;
    PERFORM set_config('app.authority_check', 'true', true);

    IF p_kind IN ('CHURCH', 'STAFF', 'SECRETARIES') THEN
        RETURN QUERY
        SELECT DISTINCT a.user_account_id
          FROM public.organization_assignments AS a
         WHERE a.tenant_id = tenant AND a.organization_id = organization AND a.revoked_at IS NULL
           AND a.role <> 'MEMBER'
           AND (p_kind <> 'SECRETARIES' OR a.role = 'MEMBERSHIP_SECRETARY');
    END IF;

    IF p_kind = 'CHURCH' THEN
        RETURN QUERY
        SELECT DISTINCT l.user_account_id
          FROM public.memberships AS m
          JOIN public.account_person_links AS l ON l.person_id = m.person_id AND l.tenant_id = m.tenant_id
         WHERE m.tenant_id = tenant AND m.organization_id = organization
           AND m.status::text IN ('ACTIVE', 'INACTIVE');
    END IF;

    IF p_kind = 'MINISTRY' THEN
        RETURN QUERY
        SELECT DISTINCT l.user_account_id
          FROM public.ministry_participants AS p
          JOIN public.memberships AS m ON m.id = p.membership_id
          JOIN public.account_person_links AS l ON l.person_id = m.person_id AND l.tenant_id = m.tenant_id
         WHERE p.ministry_id = p_ministry_id AND p.removed_at IS NULL
           AND p.tenant_id = tenant AND p.organization_id = organization;
        RETURN QUERY
        SELECT DISTINCT ml.user_account_id
          FROM public.ministry_leaders AS ml
         WHERE ml.ministry_id = p_ministry_id AND ml.removed_at IS NULL
           AND ml.tenant_id = tenant AND ml.organization_id = organization;
    END IF;

    PERFORM set_config('app.authority_check', '', true);
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

-- The account of the person holding a membership of the selected
-- organization, if they have one.
CREATE FUNCTION "app_membership_account"(p_membership_id uuid)
    RETURNS uuid
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    result uuid;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT l.user_account_id INTO result
      FROM public.memberships AS m
      JOIN public.account_person_links AS l ON l.person_id = m.person_id AND l.tenant_id = m.tenant_id
     WHERE m.id = p_membership_id
       AND m.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
       AND m.organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid;
    PERFORM set_config('app.authority_check', '', true);
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_notification_recipients"(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "app_membership_account"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_notification_recipients"(text, uuid) TO church_erp_app;
GRANT EXECUTE ON FUNCTION "app_membership_account"(uuid) TO church_erp_app;

-- The inbox has no organization context, so each notification keeps the
-- name of the organization it came from.
ALTER TABLE "notifications" ADD COLUMN "organization_name" TEXT;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_name_check"
    CHECK ("organization_name" IS NULL OR length("organization_name") <= 120);
