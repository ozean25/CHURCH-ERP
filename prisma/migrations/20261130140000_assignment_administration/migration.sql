-- Organization assignment administration (plan increment 2).
--
-- Lets an active, MFA-enrolled Organization Administrator read, create and
-- revoke assignments in the organization selected for the transaction, and
-- lets a revoked account be assigned again. Application authorization remains
-- mandatory; these policies are defence in depth (CH-05 §14).

-- 1. The previous FOR ALL self-scope policy would let any account insert or
--    update its own assignment once writes are granted (self-promotion).
--    Reduce it to reading one's own assignments.
DROP POLICY "organization_assignments_user_scope" ON "organization_assignments";
CREATE POLICY "organization_assignments_own_read"
    ON "organization_assignments"
    FOR SELECT TO church_erp_app
    USING (
        "user_account_id" =
        NULLIF(current_setting('app.user_account_id', true), '')::uuid
    );

-- 2. Authority check. A policy on organization_assignments cannot query
--    organization_assignments directly (policy recursion), so the check runs
--    in a SECURITY DEFINER function owned by the migration role. The owner is
--    subject to FORCE ROW LEVEL SECURITY; the policy below lets it read only
--    while app.authority_check is set. The function sets that flag around its
--    single query and clears it before returning or re-raising. (A function
--    SET clause cannot be used: PostgreSQL 15+ reserves SET clauses for
--    custom placeholders to superusers.) The flag is inert outside this
--    function because only policies for the migration role read it, and the
--    application never runs as that role. The function takes no arguments: it
--    answers only for the account, tenant and organization already
--    established for the transaction.
CREATE POLICY "organization_assignments_authority_check"
    ON "organization_assignments"
    FOR SELECT TO church_erp_migrator
    USING (current_setting('app.authority_check', true) = 'true');

CREATE FUNCTION "app_current_account_administers_organization"()
    RETURNS boolean
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    is_administrator boolean;
BEGIN
    PERFORM set_config('app.authority_check', 'true', true);
    SELECT EXISTS (
        SELECT 1
        FROM public.organization_assignments AS a
        JOIN public.mfa_credentials AS m
          ON m.user_account_id = a.user_account_id
         AND m.enabled_at IS NOT NULL
        WHERE a.user_account_id =
              NULLIF(current_setting('app.user_account_id', true), '')::uuid
          AND a.tenant_id =
              NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND a.organization_id =
              NULLIF(current_setting('app.organization_id', true), '')::uuid
          AND a.role = 'ORGANIZATION_ADMINISTRATOR'
          AND a.revoked_at IS NULL
    ) INTO is_administrator;
    PERFORM set_config('app.authority_check', '', true);
    RETURN is_administrator;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.authority_check', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_current_account_administers_organization"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_current_account_administers_organization"()
    TO church_erp_app;

-- 3. Administrator policies, scoped to the transaction's tenant and
--    organization.
CREATE POLICY "organization_assignments_admin_read"
    ON "organization_assignments"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "app_current_account_administers_organization"()
    );

CREATE POLICY "organization_assignments_admin_insert"
    ON "organization_assignments"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "revoked_at" IS NULL
        -- No self-assignment through the ordinary workflow (CH-05 §7).
        AND "user_account_id" <>
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        -- Privileged roles require an enrolled authenticator (DEC-082/083).
        AND (
            "role" NOT IN ('ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER')
            OR EXISTS (
                SELECT 1
                FROM "mfa_credentials"
                WHERE "mfa_credentials"."user_account_id" =
                      "organization_assignments"."user_account_id"
                  AND "mfa_credentials"."enabled_at" IS NOT NULL
            )
        )
        AND "app_current_account_administers_organization"()
    );

-- Revocation only: active rows may be marked revoked; nothing else changes
-- (UPDATE is granted on revoked_at alone).
CREATE POLICY "organization_assignments_admin_revoke"
    ON "organization_assignments"
    FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "revoked_at" IS NULL
        AND "user_account_id" <>
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "app_current_account_administers_organization"()
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "revoked_at" IS NOT NULL
        AND "app_current_account_administers_organization"()
    );

GRANT INSERT ON TABLE "organization_assignments" TO church_erp_app;
GRANT UPDATE ("revoked_at") ON TABLE "organization_assignments" TO church_erp_app;

-- 4. One active assignment per account and organization (DEC-085); revoked
--    history no longer blocks a new assignment.
DROP INDEX "organization_assignments_account_organization_key";
CREATE UNIQUE INDEX "organization_assignments_active_account_organization_key"
    ON "organization_assignments"("user_account_id", "organization_id")
    WHERE "revoked_at" IS NULL;

-- 5. The last active Organization Administrator cannot be revoked by the
--    application (DEC-083). Revocations in one organization are serialized
--    with a transaction-scoped advisory lock so concurrent revocations cannot
--    both pass the check. Operator tooling (the migration role) is exempt so a
--    compromised sole administrator can still be removed.
CREATE FUNCTION "organization_assignments_protect_last_administrator"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT pg_has_role(current_user, 'church_erp_app', 'USAGE') THEN
        RETURN NEW;
    END IF;
    IF OLD.role <> 'ORGANIZATION_ADMINISTRATOR'
       OR OLD.revoked_at IS NOT NULL
       OR NEW.revoked_at IS NULL THEN
        RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended('organization-administrators:' || OLD.organization_id::text, 0)
    );

    IF NOT EXISTS (
        SELECT 1
        FROM public.organization_assignments AS a
        WHERE a.organization_id = OLD.organization_id
          AND a.tenant_id = OLD.tenant_id
          AND a.role = 'ORGANIZATION_ADMINISTRATOR'
          AND a.revoked_at IS NULL
          AND a.id <> OLD.id
    ) THEN
        RAISE EXCEPTION 'The last active organization administrator cannot be revoked.'
            USING ERRCODE = 'P0001', HINT = 'last_organization_administrator';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "organization_assignments_protect_last_administrator"
    BEFORE UPDATE OF "revoked_at" ON "organization_assignments"
    FOR EACH ROW
    EXECUTE FUNCTION "organization_assignments_protect_last_administrator"();
