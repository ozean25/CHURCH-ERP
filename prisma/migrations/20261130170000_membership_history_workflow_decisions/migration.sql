-- Record verification, approval and rejection decisions in membership history
-- without requiring a reason. Workflow decisions out of the pending states have
-- no reason to give (they are also audited); lifecycle changes from ACTIVE or
-- INACTIVE still require one (DEC-089), as do corrections (CH-06 §7.2).
ALTER TABLE "membership_history"
    DROP CONSTRAINT "membership_history_reason_required";
ALTER TABLE "membership_history"
    ADD CONSTRAINT "membership_history_reason_required"
    CHECK (
        "event" = 'CREATED'
        OR (
            "event" = 'STATUS_CHANGED'
            AND "from_status" IN ('PENDING_VERIFICATION', 'PENDING_APPROVAL')
            AND ("reason" IS NULL OR length(btrim("reason")) BETWEEN 3 AND 500)
        )
        OR ("reason" IS NOT NULL AND length(btrim("reason")) BETWEEN 3 AND 500)
    );
