-- Retention and complete purges (stack-v2 round 2, D18/D23).
-- Server projects are deleted `retention_days` after last_opened_at, as the consent screen
-- promises. The purge row now also records the project's sources (to evict worker caches) and its
-- open multipart sessions (to abort them), captured before the cascade removes those rows.
ALTER TABLE public.purges
  ADD COLUMN source_ids text[] NOT NULL DEFAULT '{}',
  ADD COLUMN multiparts jsonb NOT NULL DEFAULT '[]';

DROP TRIGGER projects_purge ON public.projects;
CREATE OR REPLACE FUNCTION public.queue_purge() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.purges (owner, project_id, prefix, source_ids, multiparts)
  VALUES (
    OLD.owner, OLD.id,
    'u/' || regexp_replace(OLD.owner, '[^A-Za-z0-9_-]', '_', 'g') || '/' || regexp_replace(OLD.id, '[^A-Za-z0-9_-]', '_', 'g') || '/',
    ARRAY(SELECT id FROM public.sources WHERE project_id = OLD.id),
    coalesce((SELECT jsonb_agg(jsonb_build_object('key', object_key, 'id', multipart_id)) FROM public.uploads
              WHERE project_id = OLD.id AND status = 'open' AND multipart_id IS NOT NULL), '[]'::jsonb));
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.queue_purge() FROM PUBLIC;
-- BEFORE, so the sources and uploads are still there to record; same transaction as the delete.
CREATE TRIGGER projects_purge BEFORE DELETE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.queue_purge();
