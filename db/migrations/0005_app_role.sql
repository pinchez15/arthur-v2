-- Arthur's server code acts for a user as role arthur_app, not `authenticated` (stack-v2 round 2).
-- Supabase's Data API (PostgREST) runs client requests as anon/authenticated; with no privileges
-- on Arthur's tables, a Supabase JWT can't read or write rows, object keys or job payloads
-- directly. RLS policies move to arthur_app unchanged, so ownership is still enforced in Postgres.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'arthur_app') THEN CREATE ROLE arthur_app NOLOGIN; END IF;
END $$;
GRANT arthur_app TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO arthur_app;
GRANT USAGE ON SCHEMA auth TO arthur_app;
GRANT EXECUTE ON FUNCTION public.requesting_user() TO arthur_app;
GRANT EXECUTE ON FUNCTION auth.jwt() TO arthur_app;

DO $$
DECLARE r record;
BEGIN
  -- Same table privileges as authenticated had…
  FOR r IN SELECT table_name, privilege_type FROM information_schema.role_table_grants
           WHERE grantee = 'authenticated' AND table_schema = 'public' LOOP
    EXECUTE format('GRANT %s ON public.%I TO arthur_app', r.privilege_type, r.table_name);
  END LOOP;
  -- …the same policies, now for arthur_app…
  FOR r IN SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' AND 'authenticated' = ANY (roles) LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I TO arthur_app', r.policyname, r.tablename);
  END LOOP;
END $$;
-- …and nothing left for the Data API roles.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon'; END IF;
END $$;
