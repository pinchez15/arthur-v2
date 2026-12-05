-- Resumable uploads (stack-v2): a client-computed key for the file's content, so a restarted
-- upload of the same file can continue the pending one instead of sending every part again.
ALTER TABLE public.uploads ADD COLUMN file_key text;
CREATE INDEX uploads_resumable ON public.uploads (project_id, file_name, size) WHERE status = 'open';
