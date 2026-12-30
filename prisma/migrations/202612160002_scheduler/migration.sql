BEGIN;
-- Operator enables LOGIN separately after provisioning a worker-only secret.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='jarvis_sync') THEN
    CREATE ROLE jarvis_sync NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END $$;
ALTER TABLE "ConnectorBook" ADD COLUMN "wakeAt" TIMESTAMPTZ(3);
-- UPDATE also applies the SELECT policy to the replacement tuple. Only the
-- transaction moving a due job forward may see that new tuple until commit.
ALTER TABLE "ConnectorBook" ADD COLUMN "writerXid" BIGINT;
CREATE INDEX "ConnectorBook_wakeAt_idx" ON "ConnectorBook" ("wakeAt");
GRANT USAGE ON SCHEMA public TO jarvis_sync;
GRANT SELECT, UPDATE(revision,payload,"wakeAt","writerXid") ON "ConnectorBook" TO jarvis_sync;
GRANT UPDATE("wakeAt") ON "ConnectorBook" TO jarvis_app;
CREATE POLICY due_only ON "ConnectorBook" FOR SELECT TO jarvis_sync
 USING ("wakeAt" <= statement_timestamp() OR "writerXid"=pg_current_xact_id_if_assigned()::text::bigint);
CREATE POLICY claim_due ON "ConnectorBook" FOR UPDATE TO jarvis_sync
 USING ("wakeAt" <= statement_timestamp())
 WITH CHECK ("writerXid"=pg_current_xact_id()::text::bigint);
COMMIT;
