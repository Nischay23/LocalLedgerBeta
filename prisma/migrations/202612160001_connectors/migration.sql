BEGIN;
CREATE TABLE "ConnectorBook" (
 "workspaceId" UUID PRIMARY KEY REFERENCES "Workspace"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 revision INTEGER NOT NULL CHECK (revision > 0),
 payload JSONB NOT NULL CHECK (payload ? 'wrapped')
);
ALTER TABLE "ConnectorBook" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConnectorBook" FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_only ON "ConnectorBook" TO jarvis_app USING (
 "workspaceId" = nullif(current_setting('jarvis.workspace', true),'')::uuid
 AND "workspaceId" IN (SELECT id FROM "Workspace")
);
GRANT SELECT, INSERT, UPDATE(revision,payload) ON "ConnectorBook" TO jarvis_app;
COMMIT;
