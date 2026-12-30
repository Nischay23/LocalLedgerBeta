BEGIN;
CREATE TABLE "SessionAuthority" (
 id INTEGER PRIMARY KEY CHECK (id=1),
 verifier TEXT NOT NULL CHECK (verifier ~ '^[a-f0-9]{64}$')
);
REVOKE ALL ON "SessionAuthority" FROM PUBLIC, jarvis_app, jarvis_sync;
CREATE FUNCTION public.session_authorized() RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
 AS $$ SELECT EXISTS (SELECT 1 FROM public."SessionAuthority"
 WHERE verifier=encode(sha256(convert_to(current_setting('jarvis.authority',true),'UTF8')),'hex')) $$;
REVOKE ALL ON FUNCTION public.session_authorized() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.session_authorized() TO jarvis_app;
CREATE POLICY signed_in ON "Session" AS RESTRICTIVE FOR INSERT TO jarvis_app
 WITH CHECK (public.session_authorized() AND "expiresAt" <= statement_timestamp()+interval '31 minutes'
 AND "lastSeenAt" <= statement_timestamp()+interval '30 seconds'
 AND "userId" IN (SELECT id FROM "User" WHERE username=current_setting('jarvis.login',true)));
CREATE POLICY valid_touch ON "Session" AS RESTRICTIVE FOR UPDATE TO jarvis_app
 USING ("expiresAt">statement_timestamp() AND "lastSeenAt">statement_timestamp()-interval '10 minutes')
 WITH CHECK ("lastSeenAt"<=statement_timestamp()+interval '30 seconds');
COMMIT;
