-- Durable deletion of a project's stored files (stack-v2). Deleting the project row queues a purge
-- in the same transaction, so a crash after the delete can't leave files behind. The worker sweeps
-- the prefix again until any ingest that was running at delete time has lost its lease, which also
-- removes a derived file a late attempt uploaded after the first sweep.
CREATE TABLE public.purges (
  id bigserial PRIMARY KEY,
  owner text NOT NULL,
  project_id text NOT NULL,
  prefix text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_run_at timestamptz,
  runs integer NOT NULL DEFAULT 0,
  done_at timestamptz,
  error text
);
CREATE INDEX purges_pending ON public.purges (created_at) WHERE done_at IS NULL;
-- No policies: users never read or write purges. The trigger and the service role do.
ALTER TABLE public.purges ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.purges TO service_role;
GRANT USAGE ON SEQUENCE public.purges_id_seq TO service_role;

-- Must match keys.project() in lib/server/storage.ts (tested in flow.test.ts).
CREATE FUNCTION public.queue_purge() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.purges (owner, project_id, prefix)
  VALUES (OLD.owner, OLD.id, 'u/' || regexp_replace(OLD.owner, '[^A-Za-z0-9_-]', '_', 'g') || '/' || OLD.id || '/');
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.queue_purge() FROM PUBLIC;
CREATE TRIGGER projects_purge AFTER DELETE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.queue_purge();
