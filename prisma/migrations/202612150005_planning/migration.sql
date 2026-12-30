BEGIN;
CREATE TABLE "PlanningBook" (
 "workspaceId" UUID PRIMARY KEY REFERENCES "Workspace"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 revision INTEGER NOT NULL CHECK (revision > 0),
 payload JSONB NOT NULL CHECK (payload ? 'wrapped')
);
ALTER TABLE "PlanningBook" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlanningBook" FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_only ON "PlanningBook" TO jarvis_app USING (
 "workspaceId" = nullif(current_setting('jarvis.workspace', true),'')::uuid
 AND "workspaceId" IN (SELECT id FROM "Workspace")
);
GRANT SELECT, INSERT, UPDATE(revision,payload) ON "PlanningBook" TO jarvis_app;
COMMIT;
