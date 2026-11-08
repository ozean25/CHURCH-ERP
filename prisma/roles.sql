DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'church_erp_migrator') THEN
        CREATE ROLE church_erp_migrator;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'church_erp_app') THEN
        CREATE ROLE church_erp_app;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'church_erp_runtime') THEN
        CREATE ROLE church_erp_runtime;
    END IF;
END
$$;

ALTER ROLE church_erp_migrator
    LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
ALTER ROLE church_erp_app
    NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
ALTER ROLE church_erp_runtime
    LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;

GRANT church_erp_app TO church_erp_runtime;
GRANT CONNECT ON DATABASE church_erp, church_erp_test
    TO church_erp_migrator, church_erp_runtime;

ALTER SCHEMA public OWNER TO church_erp_migrator;
GRANT USAGE ON SCHEMA public TO church_erp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE church_erp_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO church_erp_app;
