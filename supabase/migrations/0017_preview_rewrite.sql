-- ---------------------------------------------------------------------------
-- 0017 — the stored rewrite
--
-- The showroom now renders the person's whole rebuilt CV, which means the
-- rewrite is no longer a single polished sentence computed alongside the
-- analysis. It is one result per bullet, and with a model configured it is one
-- API call per bullet.
--
-- That cannot be recomputed per request. A preview link is opened by its
-- recipient more than once, forwarded, and fetched by link previewers; paying
-- for a few dozen model calls on each of those would be the largest line in
-- the product's cost, and — worse — two visits would render two subtly
-- different CVs. A document somebody is deciding whether to buy has to be the
-- same document on Tuesday as it was on Monday.
--
-- So the rewrite is generated once, in the pipeline, and stored here. The
-- artifacts built from it stay derived per request, exactly as they are today:
-- a fix to a generator still reaches every preview already in the wild without
-- a regeneration pass. It is only the model output that is pinned.
--
-- Nullable, and every reader falls back to the deterministic rewriter when it
-- is absent, so previews generated before this migration keep working and
-- render a complete CV.
-- ---------------------------------------------------------------------------

alter table public.career_previews
  add column if not exists rewrite jsonb;

comment on column public.career_previews.rewrite is
  'Section-by-section CV rewrite, generated once at pipeline time. Every line in it has passed the grounding gate; ungrounded candidates were discarded before storage, never stored with a flag.';
