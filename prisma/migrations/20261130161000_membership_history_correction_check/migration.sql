-- A correction must record which fields changed. "changes IS NOT NULL"
-- accepted the JSON literal null (and an empty object), which records nothing;
-- require a non-empty JSON object instead (CH-06 §7.2).
ALTER TABLE "membership_history"
    DROP CONSTRAINT "membership_history_correction_shape";
ALTER TABLE "membership_history"
    ADD CONSTRAINT "membership_history_correction_shape"
    CHECK (
        "event" <> 'CORRECTED'
        OR (
            "changes" IS NOT NULL
            AND jsonb_typeof("changes") = 'object'
            AND "changes" <> '{}'::jsonb
        )
    );
