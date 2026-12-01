-- Least privilege for the global (not tenant-scoped) account tables and the
-- audit log, from the user_accounts RLS review (CH-04 section "Account and
-- authentication tables").
--
-- Accounts and sessions are never deleted by the application: sessions end by
-- setting revoked_at, and accounts are deactivated, not removed. Operator
-- tooling (the migration role) keeps the ability to delete.
REVOKE DELETE ON TABLE "user_accounts" FROM church_erp_app;
REVOKE DELETE ON TABLE "user_sessions" FROM church_erp_app;

-- The audit log is append-only for the application: it may record events but
-- not read them back, so a defect elsewhere cannot list another tenant's
-- events. (UPDATE and DELETE were never granted.) A future activity-history
-- feature must add a tenant-scoped RLS read policy before granting SELECT.
REVOKE SELECT ON TABLE "audit_events" FROM church_erp_app;
