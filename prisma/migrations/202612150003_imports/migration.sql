BEGIN;
CREATE TABLE "ImportBatch" (
 "workspaceId" UUID NOT NULL REFERENCES "Workspace"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 id UUID NOT NULL,
 fingerprint TEXT NOT NULL,
 payload JSONB NOT NULL CHECK (payload ? 'wrapped'),
 original JSONB CHECK (original ? 'wrapped'),
 attempts INTEGER NOT NULL DEFAULT 1,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("workspaceId",id)
);
CREATE UNIQUE INDEX "ImportBatch_workspaceId_fingerprint_key" ON "ImportBatch" ("workspaceId",fingerprint);
ALTER TABLE "ImportBatch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ImportBatch" FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_only ON "ImportBatch" TO jarvis_app USING (
 "workspaceId" = nullif(current_setting('jarvis.workspace', true),'')::uuid
 AND "workspaceId" IN (SELECT id FROM "Workspace"));
GRANT SELECT, INSERT, UPDATE(attempts,original) ON "ImportBatch" TO jarvis_app;
COMMIT;
