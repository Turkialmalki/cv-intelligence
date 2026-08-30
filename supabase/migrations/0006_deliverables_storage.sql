-- ---------------------------------------------------------------------------
-- Private storage bucket for finished deliverables (rewritten CV, PDF, etc).
--
-- Same posture as `cv-uploads` in 0003: private, no policies for anon or
-- authenticated, reachable only through the server with the service role,
-- which mints a short-lived signed URL when a candidate follows a delivery
-- link. A deliverable is the candidate's own document and must never sit on
-- a public URL.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'deliverables',
  'deliverables',
  false,
  20971520, -- 20 MB: final CVs are larger than uploads once designed.
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'text/plain',
    'image/png',
    'application/zip'
  ]
)
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
