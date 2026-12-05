-- On hosted Supabase the auth schema belongs to Supabase Auth, and arthur_app can't use it.
-- Arthur never uses Supabase Auth: its server verifies the Clerk session and sets the claims
-- itself (lib/server/db.ts). Read the same setting auth.jwt() reads, directly.
CREATE OR REPLACE FUNCTION public.requesting_user() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb->>'sub', '') $$;
