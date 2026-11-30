-- Member self-service organization listing.
--
-- Lets an account read the memberships of its own linked person across the
-- organizations of that person's tenant, so the organization selector can list
-- them. The existing memberships policies require app.organization_id, which is
-- unknown before an organization has been chosen.
--
-- The application sets app.linked_person_id only after reading the caller's
-- own account_person_links row (account_person_links_own_read), and sets
-- app.member_self_listing for that one read-only transaction.
--
-- This policy intentionally does not reference account_person_links:
-- account_person_links_transfer_scoped_read already queries memberships, so a
-- memberships policy that queried account_person_links would recurse.
CREATE POLICY "memberships_linked_person_listing"
    ON "memberships"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "person_id" =
            NULLIF(current_setting('app.linked_person_id', true), '')::uuid
        AND current_setting('app.member_self_listing', true) = 'true'
    );
