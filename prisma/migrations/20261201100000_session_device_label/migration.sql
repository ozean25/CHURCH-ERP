-- A coarse, human-readable description of the device a session signed in
-- from ("Chrome on Windows"), so people can recognise their sessions on the
-- Account security page. The raw User-Agent string is never stored.
ALTER TABLE "user_sessions"
    ADD COLUMN "device_label" VARCHAR(80);
