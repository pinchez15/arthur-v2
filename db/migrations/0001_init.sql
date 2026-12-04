-- Arthur server-mode metadata. Source data never lives here: originals and derived files are in
-- object storage; this database holds references, manifests, jobs and usage. PRD §7.1, §9, §10.
-- RLS: every user-facing table is scoped to the Clerk user id in auth.jwt()->>'sub'.

CREATE OR REPLACE FUNCTION public.requesting_user() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT nullif(auth.jwt()->>'sub', '') $$;

CREATE TABLE public.projects (
  id text PRIMARY KEY,
  owner text NOT NULL DEFAULT public.requesting_user(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  manifest jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  retention_days integer NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 1 AND 365),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_opened_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX projects_owner ON public.projects (owner) WHERE deleted_at IS NULL;

CREATE TABLE public.sources (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  owner text NOT NULL DEFAULT public.requesting_user(),
  revision integer NOT NULL DEFAULT 1,
  file_name text NOT NULL,
  size bigint NOT NULL CHECK (size >= 0),
  sha256 text,
  status text NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'ingesting', 'ready', 'error', 'deleted')),
  object_key text NOT NULL,
  derived_key text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sources_project ON public.sources (project_id);

-- One row per upload attempt. Consent is recorded before any bytes move (PRD §7.2).
CREATE TABLE public.uploads (
  id text PRIMARY KEY,
  owner text NOT NULL DEFAULT public.requesting_user(),
  project_id text NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  source_id text NOT NULL REFERENCES public.sources (id) ON DELETE CASCADE,
  multipart_id text,
  object_key text NOT NULL,
  size bigint NOT NULL CHECK (size > 0),
  part_size integer NOT NULL CHECK (part_size >= 5242880),
  parts_total integer NOT NULL CHECK (parts_total BETWEEN 1 AND 10000),
  consent jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'aborted', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours'
);

-- Jobs: written by the API on the user's behalf, claimed and updated only by the worker (service role).
CREATE TABLE public.jobs (
  id text PRIMARY KEY,
  owner text NOT NULL DEFAULT public.requesting_user(),
  project_id text NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('ingest', 'query', 'purge')),
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
  attempt integer NOT NULL DEFAULT 0,
  lease_owner text,
  lease_expires_at timestamptz,
  result jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_queue ON public.jobs (status, created_at) WHERE status IN ('queued', 'running');

-- Quota ledger. Reservations are taken atomically before upload grants are issued.
CREATE TABLE public.accounts (
  owner text PRIMARY KEY DEFAULT public.requesting_user(),
  bytes_reserved bigint NOT NULL DEFAULT 0 CHECK (bytes_reserved >= 0),
  query_ms_today bigint NOT NULL DEFAULT 0,
  usage_day date NOT NULL DEFAULT current_date
);

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects FORCE ROW LEVEL SECURITY;
ALTER TABLE public.sources FORCE ROW LEVEL SECURITY;
ALTER TABLE public.uploads FORCE ROW LEVEL SECURITY;
ALTER TABLE public.jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.accounts FORCE ROW LEVEL SECURITY;

CREATE POLICY own_projects ON public.projects FOR ALL TO authenticated
  USING (owner = public.requesting_user()) WITH CHECK (owner = public.requesting_user());
CREATE POLICY own_sources ON public.sources FOR ALL TO authenticated
  USING (owner = public.requesting_user()) WITH CHECK (owner = public.requesting_user()
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner = public.requesting_user()));
CREATE POLICY own_uploads ON public.uploads FOR ALL TO authenticated
  USING (owner = public.requesting_user()) WITH CHECK (owner = public.requesting_user()
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner = public.requesting_user()));
CREATE POLICY read_own_jobs ON public.jobs FOR SELECT TO authenticated USING (owner = public.requesting_user());
CREATE POLICY queue_own_jobs ON public.jobs FOR INSERT TO authenticated WITH CHECK (owner = public.requesting_user()
  AND status = 'queued' AND attempt = 0 AND lease_owner IS NULL
  AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner = public.requesting_user()));
CREATE POLICY cancel_own_jobs ON public.jobs FOR UPDATE TO authenticated
  USING (owner = public.requesting_user()) WITH CHECK (owner = public.requesting_user() AND status = 'cancelled');
CREATE POLICY own_account ON public.accounts FOR ALL TO authenticated
  USING (owner = public.requesting_user()) WITH CHECK (owner = public.requesting_user());

GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects, public.sources, public.uploads, public.accounts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.jobs TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT EXECUTE ON FUNCTION public.requesting_user() TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public._migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
