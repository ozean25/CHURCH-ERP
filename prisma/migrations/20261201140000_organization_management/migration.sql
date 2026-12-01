-- Organization management, database layer (plan increment OM1; DEC-112 to
-- DEC-115).
--
-- 1. Closes an over-broad grant: the application role could insert, update
--    and delete any organization of its tenant, and insert tenants, under a
--    FOR ALL tenant policy. Organizations and tenants are now created,
--    activated, suspended and closed only by operator tooling or a definer
--    function; the application may only edit the profile of its own
--    organization, as an MFA-enrolled Organization Administrator.
-- 2. Adds profile fields, explicit organization relationships, and a definer
--    function with which a church's administrator creates a branch or
--    congregation and becomes its first administrator.
-- Application authorization remains mandatory; these rules are defence in depth.

-- 1. Reads only for the application; no direct inserts or deletes.
DROP POLICY "tenants_tenant_isolation" ON "tenants";
CREATE POLICY "tenants_tenant_isolation" ON "tenants"
    FOR SELECT TO church_erp_app
    USING ("id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

DROP POLICY "organizations_tenant_isolation" ON "organizations";
CREATE POLICY "organizations_tenant_isolation" ON "organizations"
    FOR SELECT TO church_erp_app
    USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

REVOKE INSERT, UPDATE, DELETE ON TABLE "tenants" FROM church_erp_app;
REVOKE INSERT, UPDATE, DELETE ON TABLE "organizations" FROM church_erp_app;

-- 2. Profile (DEC-112).
ALTER TABLE "organizations"
    ADD COLUMN "contact_email" TEXT,
    ADD COLUMN "contact_phone" TEXT,
    ADD COLUMN "address" TEXT,
    ADD CONSTRAINT "organizations_name_check" CHECK (length(btrim("name")) BETWEEN 2 AND 120) NOT VALID,
    ADD CONSTRAINT "organizations_contact_email_check"
        CHECK ("contact_email" IS NULL OR (length("contact_email") <= 254 AND "contact_email" ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
    ADD CONSTRAINT "organizations_contact_phone_check"
        CHECK ("contact_phone" IS NULL OR "contact_phone" ~ '^\+?[0-9 ()-]{6,40}$'),
    ADD CONSTRAINT "organizations_address_check"
        CHECK ("address" IS NULL OR length(btrim("address")) BETWEEN 1 AND 300);

GRANT UPDATE ("name", "contact_email", "contact_phone", "address", "timezone", "updated_at")
    ON TABLE "organizations" TO church_erp_app;

-- Only the selected organization, only as its MFA Administrator, only with
-- the purpose flag. Status, type and tenant are not granted at all.
CREATE POLICY "organizations_profile_update" ON "organizations"
    FOR UPDATE TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.organization_action', true) = 'true'
        AND COALESCE("app_current_organization_role"() = 'ORGANIZATION_ADMINISTRATOR', false)
    )
    WITH CHECK (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        AND current_setting('app.organization_action', true) = 'true'
        AND COALESCE("app_current_organization_role"() = 'ORGANIZATION_ADMINISTRATOR', false)
    );

-- A time zone must be one PostgreSQL knows (IANA names, as the API uses).
CREATE FUNCTION "organizations_check_profile"()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = NEW.timezone) THEN
        RAISE EXCEPTION 'Unknown time zone: %', NEW.timezone
            USING ERRCODE = 'P0001', HINT = 'organization_time_zone';
    END IF;
    NEW.updated_at := CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "organizations_check_profile"
    BEFORE INSERT OR UPDATE OF "timezone", "name", "contact_email", "contact_phone", "address"
    ON "organizations"
    FOR EACH ROW EXECUTE FUNCTION "organizations_check_profile"();

-- 3. Explicit relationships (CH-06 §4; DEC-113, DEC-114).
CREATE TYPE "OrganizationRelationshipType" AS ENUM ('OPERATES_BRANCH', 'CONTAINS_CONGREGATION');

CREATE TABLE "organization_relationships" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "parent_organization_id" UUID NOT NULL,
    "child_organization_id" UUID NOT NULL,
    "relationship_type" "OrganizationRelationshipType" NOT NULL,
    "created_by_account_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),

    CONSTRAINT "organization_relationships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "organization_relationships_parent_fkey"
        FOREIGN KEY ("parent_organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "organization_relationships_child_fkey"
        FOREIGN KEY ("child_organization_id", "tenant_id")
        REFERENCES "organizations"("id", "tenant_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "organization_relationships_created_by_fkey"
        FOREIGN KEY ("created_by_account_id") REFERENCES "user_accounts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "organization_relationships_not_self_check"
        CHECK ("parent_organization_id" <> "child_organization_id")
);

-- A unit has at most one current parent. Units are only ever created as new
-- organizations under an existing church (section 4), so no cycle can form.
CREATE UNIQUE INDEX "organization_relationships_child_active_key"
    ON "organization_relationships"("child_organization_id") WHERE "ended_at" IS NULL;
CREATE INDEX "organization_relationships_parent_idx"
    ON "organization_relationships"("tenant_id", "parent_organization_id");

ALTER TABLE "organization_relationships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_relationships" FORCE ROW LEVEL SECURITY;

-- Visible from either side to anyone who belongs to that side (DEC-114).
CREATE POLICY "organization_relationships_read"
    ON "organization_relationships" FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND (
            "parent_organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
            OR "child_organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
        )
        AND "app_current_account_belongs_to_organization"()
    );

CREATE POLICY "organization_relationships_operator"
    ON "organization_relationships" FOR ALL TO church_erp_migrator
    USING (current_setting('app.assignment_admin', true) = 'true')
    WITH CHECK (current_setting('app.assignment_admin', true) = 'true');

REVOKE ALL ON TABLE "organization_relationships" FROM church_erp_app;
GRANT SELECT ON TABLE "organization_relationships" TO church_erp_app;

-- 4. Creating a branch or congregation (DEC-113). One transaction: the new
--    active unit in the same tenant, its relationship to the current church,
--    and the caller as its first administrator. Only an MFA-enrolled
--    Organization Administrator of the current, active church may call it.
CREATE FUNCTION "app_create_organization_unit"(p_name text, p_type "OrganizationType", p_timezone text)
    RETURNS uuid
    LANGUAGE plpgsql
    VOLATILE
    SECURITY DEFINER
    SET search_path = pg_catalog, public
AS $$
DECLARE
    account_id uuid := NULLIF(current_setting('app.user_account_id', true), '')::uuid;
    tenant uuid := NULLIF(current_setting('app.tenant_id', true), '')::uuid;
    parent uuid := NULLIF(current_setting('app.organization_id', true), '')::uuid;
    parent_type "OrganizationType";
    parent_status "OrganizationStatus";
    unit_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
    unit uuid := gen_random_uuid();
BEGIN
    IF current_setting('app.organization_action', true) IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'Organization changes need the organization action flag.'
            USING ERRCODE = '42501';
    END IF;
    IF NOT COALESCE(public.app_current_organization_role() = 'ORGANIZATION_ADMINISTRATOR', false) THEN
        RAISE EXCEPTION 'Only an Organization Administrator of this church may create a branch or congregation.'
            USING ERRCODE = '42501', HINT = 'organization_unit_not_authorized';
    END IF;
    IF p_type NOT IN ('BRANCH', 'CONGREGATION') THEN
        RAISE EXCEPTION 'Only branches and congregations can be created here.'
            USING ERRCODE = 'P0001', HINT = 'organization_unit_type';
    END IF;

    PERFORM set_config('app.assignment_admin', 'true', true);
    -- Serialize unit creation per tenant so the name check cannot race.
    PERFORM pg_advisory_xact_lock(hashtextextended('organization-units:' || tenant::text, 0));

    SELECT o.type, o.status INTO parent_type, parent_status
      FROM public.organizations AS o
     WHERE o.id = parent AND o.tenant_id = tenant;
    IF parent_type IS DISTINCT FROM 'CHURCH' OR parent_status IS DISTINCT FROM 'ACTIVE' THEN
        RAISE EXCEPTION 'Branches and congregations are created under an active church.'
            USING ERRCODE = 'P0001', HINT = 'organization_unit_parent';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.organizations AS o
         WHERE o.tenant_id = tenant AND lower(btrim(o.name)) = lower(unit_name)
    ) THEN
        RAISE EXCEPTION 'An organization named % already exists in this church.', unit_name
            USING ERRCODE = 'P0001', HINT = 'organization_unit_name_taken';
    END IF;

    INSERT INTO public.organizations ("id", "tenant_id", "name", "type", "status", "timezone")
    VALUES (unit, tenant, unit_name, p_type, 'ACTIVE', p_timezone);

    INSERT INTO public.organization_relationships
        ("id", "tenant_id", "parent_organization_id", "child_organization_id", "relationship_type", "created_by_account_id")
    VALUES (
        gen_random_uuid(), tenant, parent, unit,
        CASE p_type WHEN 'BRANCH' THEN 'OPERATES_BRANCH'::"OrganizationRelationshipType"
                    ELSE 'CONTAINS_CONGREGATION'::"OrganizationRelationshipType" END,
        account_id
    );

    INSERT INTO public.organization_assignments ("id", "user_account_id", "organization_id", "tenant_id", "role")
    VALUES (gen_random_uuid(), account_id, unit, tenant, 'ORGANIZATION_ADMINISTRATOR');

    PERFORM set_config('app.assignment_admin', '', true);
    RETURN unit;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.assignment_admin', '', true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION "app_create_organization_unit"(text, "OrganizationType", text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app_create_organization_unit"(text, "OrganizationType", text) TO church_erp_app;
