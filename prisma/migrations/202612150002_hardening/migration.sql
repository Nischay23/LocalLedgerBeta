BEGIN;
ALTER TABLE "LedgerEntry" ALTER COLUMN "amountMinor" DROP NOT NULL, ALTER COLUMN currency DROP NOT NULL;
ALTER TABLE "Session" ADD COLUMN "lastSeenAt" timestamptz(3) NOT NULL DEFAULT now();
CREATE TABLE "Recovery" (
  "userId" uuid PRIMARY KEY REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  digest text NOT NULL,
  "expiresAt" timestamptz(3) NOT NULL
);
CREATE TABLE "VaultDocument" (
  "workspaceId" uuid NOT NULL REFERENCES "Workspace"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  id uuid NOT NULL, payload jsonb NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY ("workspaceId",id)
);
GRANT SELECT, INSERT, DELETE ON "VaultDocument" TO jarvis_app;
GRANT UPDATE ("lastSeenAt") ON "Session" TO jarvis_app;

ALTER TABLE "Session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Session" FORCE ROW LEVEL SECURITY;
CREATE POLICY presented ON "Session" TO jarvis_app
  USING (digest = current_setting('jarvis.session', true))
  WITH CHECK (digest = current_setting('jarvis.session', true));
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" FORCE ROW LEVEL SECURITY;
CREATE POLICY identity ON "User" FOR SELECT TO jarvis_app USING (
  username = current_setting('jarvis.login', true)
  OR id IN (SELECT "userId" FROM "Session")
);
ALTER TABLE "Workspace" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Workspace" FORCE ROW LEVEL SECURITY;
CREATE POLICY owned ON "Workspace" FOR SELECT TO jarvis_app USING (
  "ownerId" IN (SELECT "userId" FROM "Session"
    WHERE "expiresAt" > now() AND "lastSeenAt" > now() - interval '10 minutes')
);

ALTER TABLE "VaultDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VaultDocument" FORCE ROW LEVEL SECURITY;
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['SourceRecord','Account','LedgerEntry','Conversation','VaultDocument'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS workspace_only ON %I', tbl);
    EXECUTE format('CREATE POLICY workspace_only ON %I TO jarvis_app
      USING ("workspaceId" = nullif(current_setting(''jarvis.workspace'', true), '''')::uuid
          AND "workspaceId" IN (SELECT id FROM "Workspace"))', tbl);
  END LOOP;
END $$;
-- Existing rows are converted offline by db:encrypt. New writes must be sealed.
ALTER TABLE "LedgerEntry" ADD CONSTRAINT ledger_sealed CHECK (
  "amountMinor" IS NULL AND currency IS NULL AND details ? 'wrapped') NOT VALID;
ALTER TABLE "Account" ADD CONSTRAINT account_sealed CHECK (details ? 'wrapped') NOT VALID;
ALTER TABLE "SourceRecord" ADD CONSTRAINT source_sealed CHECK (snapshot ? 'wrapped') NOT VALID;
ALTER TABLE "Conversation" ADD CONSTRAINT conversation_sealed CHECK (question = 'sealed' AND reply ? 'wrapped') NOT VALID;
ALTER TABLE "VaultDocument" ADD CONSTRAINT document_sealed CHECK (payload ? 'wrapped');
COMMIT;
