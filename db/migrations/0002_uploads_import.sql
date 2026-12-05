-- What to import once the bytes arrive: chosen at consent time, applied by the ingest job.
ALTER TABLE public.uploads ADD COLUMN file_name text NOT NULL DEFAULT '';
ALTER TABLE public.uploads ADD COLUMN dataset_name text NOT NULL DEFAULT '';
ALTER TABLE public.uploads ADD COLUMN options jsonb NOT NULL DEFAULT '{}';
-- Name of the engine table inside the derived source.duckdb.
ALTER TABLE public.sources ADD COLUMN table_name text;
