ALTER TABLE "memberships"
    ADD COLUMN "requested_by_account_id" UUID;

ALTER TABLE "memberships"
    ADD CONSTRAINT "memberships_requested_by_account_id_fkey"
    FOREIGN KEY ("requested_by_account_id")
    REFERENCES "user_accounts"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;

CREATE INDEX "memberships_requester_status_idx"
    ON "memberships"("requested_by_account_id", "status");

CREATE UNIQUE INDEX "memberships_one_open_request_per_person_idx"
    ON "memberships"("tenant_id", "organization_id", "person_id")
    WHERE "status" IN ('PENDING_VERIFICATION', 'PENDING_APPROVAL');

CREATE FUNCTION public.list_requestable_organizations(
    search_term TEXT,
    result_limit INTEGER,
    result_offset INTEGER
)
RETURNS TABLE (
    "id" UUID,
    "name" TEXT,
    "type" public."OrganizationType"
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM set_config('app.assignment_admin', 'true', true);
    RETURN QUERY
    SELECT organization."id", organization."name", organization."type"
    FROM public."organizations" AS organization
    JOIN public."tenants" AS tenant
      ON tenant."id" = organization."tenant_id"
    WHERE organization."status" = 'ACTIVE'
      AND tenant."status" = 'ACTIVE'
      AND (
        NULLIF(trim(search_term), '') IS NULL
        OR organization."name" ILIKE '%' || trim(search_term) || '%'
      )
    ORDER BY lower(organization."name"), organization."id"
    LIMIT LEAST(GREATEST(result_limit, 1), 51)
    OFFSET GREATEST(result_offset, 0);
END;
$$;

ALTER FUNCTION public.list_requestable_organizations(TEXT, INTEGER, INTEGER)
    OWNER TO church_erp_migrator;
REVOKE ALL ON FUNCTION public.list_requestable_organizations(TEXT, INTEGER, INTEGER)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_requestable_organizations(TEXT, INTEGER, INTEGER)
    TO church_erp_app;

CREATE FUNCTION public.resolve_requestable_organization(target_organization_id UUID)
RETURNS TABLE (
    "organization_id" UUID,
    "tenant_id" UUID
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM set_config('app.assignment_admin', 'true', true);
    RETURN QUERY
    SELECT organization."id", organization."tenant_id"
    FROM public."organizations" AS organization
    JOIN public."tenants" AS tenant
      ON tenant."id" = organization."tenant_id"
    WHERE organization."id" = target_organization_id
      AND organization."status" = 'ACTIVE'
      AND tenant."status" = 'ACTIVE';
END;
$$;

ALTER FUNCTION public.resolve_requestable_organization(UUID)
    OWNER TO church_erp_migrator;
REVOKE ALL ON FUNCTION public.resolve_requestable_organization(UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_requestable_organization(UUID)
    TO church_erp_app;

CREATE POLICY "people_account_link_read_scope"
    ON "people"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND EXISTS (
            SELECT 1
            FROM "account_person_links"
            WHERE "account_person_links"."person_id" = "people"."id"
              AND "account_person_links"."tenant_id" = "people"."tenant_id"
              AND "account_person_links"."user_account_id" =
                  NULLIF(current_setting('app.user_account_id', true), '')::uuid
        )
    );

CREATE POLICY "people_membership_request_insert"
    ON "people"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND current_setting('app.membership_request_action', true) = 'true'
        AND EXISTS (
            SELECT 1
            FROM "organizations"
            JOIN "tenants"
              ON "tenants"."id" = "organizations"."tenant_id"
            WHERE "organizations"."id" =
                    NULLIF(current_setting('app.organization_id', true), '')::uuid
              AND "organizations"."tenant_id" = "people"."tenant_id"
              AND "organizations"."status" = 'ACTIVE'
              AND "tenants"."status" = 'ACTIVE'
        )
    );

CREATE POLICY "memberships_requester_read_scope"
    ON "memberships"
    FOR SELECT TO church_erp_app
    USING (
        "requested_by_account_id" =
        NULLIF(current_setting('app.user_account_id', true), '')::uuid
    );

CREATE POLICY "memberships_self_request_insert"
    ON "memberships"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "requested_by_account_id" =
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND "status" = 'PENDING_VERIFICATION'
        AND "joined_at" IS NULL
        AND "ended_at" IS NULL
        AND current_setting('app.membership_request_action', true) = 'true'
        AND EXISTS (
            SELECT 1
            FROM "user_accounts"
            WHERE "user_accounts"."id" = "memberships"."requested_by_account_id"
              AND "user_accounts"."status" = 'ACTIVE'
              AND "user_accounts"."email_verified_at" IS NOT NULL
        )
    );

CREATE POLICY "memberships_secretary_review_update"
    ON "memberships"
    FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "status" IN ('PENDING_VERIFICATION', 'PENDING_APPROVAL')
        AND EXISTS (
            SELECT 1
            FROM "organization_assignments"
            WHERE "organization_assignments"."user_account_id" =
                    NULLIF(current_setting('app.user_account_id', true), '')::uuid
              AND "organization_assignments"."tenant_id" = "memberships"."tenant_id"
              AND "organization_assignments"."organization_id" = "memberships"."organization_id"
              AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
              AND "organization_assignments"."revoked_at" IS NULL
        )
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "organization_id" =
            NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND "status" IN ('PENDING_APPROVAL', 'ACTIVE', 'REJECTED')
        AND EXISTS (
            SELECT 1
            FROM "organization_assignments"
            WHERE "organization_assignments"."user_account_id" =
                    NULLIF(current_setting('app.user_account_id', true), '')::uuid
              AND "organization_assignments"."tenant_id" = "memberships"."tenant_id"
              AND "organization_assignments"."organization_id" = "memberships"."organization_id"
              AND "organization_assignments"."role" = 'MEMBERSHIP_SECRETARY'
              AND "organization_assignments"."revoked_at" IS NULL
        )
    );

CREATE POLICY "account_person_links_membership_request_insert"
    ON "account_person_links"
    FOR INSERT TO church_erp_app
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "user_account_id" =
            NULLIF(current_setting('app.user_account_id', true), '')::uuid
        AND current_setting('app.membership_request_action', true) = 'true'
        AND EXISTS (
            SELECT 1
            FROM "memberships"
            WHERE "memberships"."person_id" = "account_person_links"."person_id"
              AND "memberships"."tenant_id" = "account_person_links"."tenant_id"
              AND "memberships"."organization_id" =
                  NULLIF(current_setting('app.organization_id', true), '')::uuid
              AND "memberships"."requested_by_account_id" =
                  NULLIF(current_setting('app.user_account_id', true), '')::uuid
              AND "memberships"."status" = 'PENDING_VERIFICATION'
        )
    );

GRANT INSERT ON TABLE "people", "account_person_links", "memberships"
    TO church_erp_app;
GRANT UPDATE ("status", "joined_at", "updated_at") ON TABLE "memberships"
    TO church_erp_app;
