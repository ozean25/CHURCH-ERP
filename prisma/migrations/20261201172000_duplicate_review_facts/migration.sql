-- Duplicate review facts (plan increment DR2; DEC-122, DEC-123).
--
-- What a reviewer needs to decide a pair, without granting wider reads:
-- whether each person has a sign-in account, whether a transfer is open, and
-- why each record could not be kept. Attendance marks and ministry places are
-- counted for Membership Secretaries only: Administrators and Auditors never
-- see who attended or who takes part (DEC-091, DEC-103).
CREATE FUNCTION "app_duplicate_review_facts"(p_review uuid)
    RETURNS TABLE (
        membership_id uuid,
        has_sign_in_account boolean,
        transfer_in_progress boolean,
        attendance_marks integer,
        ministry_places integer,
        keep_problem text
    )
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    review public.duplicate_reviews%ROWTYPE;
    is_secretary boolean;
BEGIN
    PERFORM public.app_duplicate_begin(false);
    IF NOT COALESCE(public.app_current_organization_role() IN (
        'MEMBERSHIP_SECRETARY', 'ORGANIZATION_ADMINISTRATOR', 'READ_ONLY_AUDITOR'
    ), false) THEN
        RAISE EXCEPTION 'Duplicate reviews are not available for your role.'
            USING ERRCODE = '42501', HINT = 'duplicate_not_authorized';
    END IF;
    is_secretary := public.app_current_account_is_membership_secretary();
    PERFORM set_config('app.duplicate_action', 'true', true);

    SELECT * INTO review FROM public.duplicate_reviews
     WHERE id = p_review
       AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
       AND organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid;
    IF review.id IS NULL THEN
        RAISE EXCEPTION 'The review was not found.' USING ERRCODE = 'P0002', HINT = 'duplicate_review_not_found';
    END IF;

    RETURN QUERY
    SELECT x.id,
           EXISTS (SELECT 1 FROM public.account_person_links AS l WHERE l.person_id = x.person_id),
           EXISTS (SELECT 1 FROM public.membership_transfers AS t
                    WHERE t.membership_id = x.id
                      AND t.status IN ('PENDING_SOURCE_APPROVAL', 'PENDING_RECEIVING_APPROVAL')),
           CASE WHEN is_secretary THEN
               (SELECT count(*)::integer FROM public.attendance_records AS r WHERE r.membership_id = x.id)
           END,
           CASE WHEN is_secretary THEN
               (SELECT count(*)::integer FROM public.ministry_participants AS p
                 WHERE p.membership_id = x.id AND p.removed_at IS NULL)
           END,
           CASE WHEN review.status = 'OPEN' THEN
               public.app_duplicate_merge_problem(
                   x.id,
                   CASE WHEN x.id = review.membership_a_id THEN review.membership_b_id ELSE review.membership_a_id END)
           END
      FROM public.memberships AS x
     WHERE x.id IN (review.membership_a_id, review.membership_b_id);

    PERFORM public.app_duplicate_end();
EXCEPTION WHEN OTHERS THEN
    PERFORM public.app_duplicate_end();
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_duplicate_review_facts"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_duplicate_review_facts"(uuid) TO church_erp_app;
