-- Run once by the PostgreSQL image on a new local volume.
DO $$
DECLARE
    secret text := btrim(pg_read_file('/run/secrets/db_app'), E'\r\n');
BEGIN
    IF length(secret) < 32 THEN RAISE EXCEPTION 'Missing runtime secret'; END IF;
    EXECUTE format('CREATE ROLE jarvis_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', secret);
END $$;
