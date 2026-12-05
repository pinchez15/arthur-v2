-- Storage quota counts what Arthur stores, not just what the user sent (stack-v2 round 2):
-- the original plus its derived database. One function computes usage everywhere.
ALTER TABLE public.sources ADD COLUMN derived_size bigint NOT NULL DEFAULT 0;

-- A ready source counts its original and derived file; one still uploading or processing
-- reserves twice its size, a conservative estimate for the derived copy.
-- Security invoker: as arthur_app, RLS limits it to the caller's own sources.
CREATE FUNCTION public.storage_used(who text) RETURNS bigint LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(sum(CASE WHEN status = 'ready' THEN size + derived_size WHEN status IN ('uploading', 'ingesting') THEN size * 2 ELSE 0 END), 0)::bigint
  FROM public.sources WHERE owner = who
$$;
REVOKE ALL ON FUNCTION public.storage_used(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_used(text) TO arthur_app, service_role;
