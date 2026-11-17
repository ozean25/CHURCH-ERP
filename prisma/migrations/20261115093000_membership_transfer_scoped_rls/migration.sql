CREATE POLICY "memberships_transfer_source_read"
    ON "memberships"
    FOR SELECT TO church_erp_app
    USING (
        "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND "id" =
            NULLIF(current_setting('app.transfer_source_membership_id', true), '')::uuid
        AND (
            current_setting('app.membership_transfer_action', true) = 'true'
            OR current_setting('app.membership_transfer_read', true) = 'true'
        )
    );

CREATE POLICY "membership_transfers_operator_provisioning"
    ON "membership_transfers"
    FOR ALL TO church_erp_migrator
    USING (
        current_setting('app.membership_transfer_admin', true) = 'true'
    )
    WITH CHECK (
        current_setting('app.membership_transfer_admin', true) = 'true'
    );

CREATE POLICY "transfer_approvals_operator_provisioning"
    ON "transfer_approvals"
    FOR ALL TO church_erp_migrator
    USING (
        current_setting('app.membership_transfer_admin', true) = 'true'
    )
    WITH CHECK (
        current_setting('app.membership_transfer_admin', true) = 'true'
    );
