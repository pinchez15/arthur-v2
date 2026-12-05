-- Ingest reserves the real size of the processed copy before storing it (stack-v2 round 4).
-- While ingesting, a source counts its original plus the larger of the 2 × estimate's second half
-- and the derived size it has reserved, so concurrent imports see each other's reservations.
CREATE OR REPLACE FUNCTION public.storage_used(who text) RETURNS bigint LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(sum(CASE
    WHEN status = 'ready' THEN size + derived_size
    WHEN status IN ('uploading', 'ingesting') THEN size + greatest(size, derived_size)
    ELSE 0 END), 0)::bigint
  FROM public.sources WHERE owner = who
$$;
