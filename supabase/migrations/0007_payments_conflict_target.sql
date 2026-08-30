-- ---------------------------------------------------------------------------
-- Fix: the payment webhook could never record a payment.
--
-- 0001 created the uniqueness guarantee as a *partial* index:
--
--     create unique index payments_provider_reference_idx
--       on public.payments (provider, provider_reference)
--       where provider_reference is not null;
--
-- but the webhook upserts with `ON CONFLICT (provider, provider_reference)`.
-- Postgres will not infer a partial index unless the statement repeats the
-- index predicate, so every webhook failed with
--     42P10: there is no unique or exclusion constraint matching the
--            ON CONFLICT specification
-- which the route reported as a 500 — telling the provider to retry a request
-- that could never succeed.
--
-- The predicate was never load-bearing. Postgres treats NULLs as distinct in
-- a unique index by default, so a plain unique index permits any number of
-- rows with a NULL provider_reference while still enforcing uniqueness for
-- real ones — identical semantics, and a valid conflict target.
-- ---------------------------------------------------------------------------

-- Guard against pre-existing duplicates, which would make the index creation
-- fail with a message that does not explain itself.
do $$
declare
  duplicates integer;
begin
  select count(*) into duplicates
  from (
    select provider, provider_reference
    from public.payments
    where provider_reference is not null
    group by provider, provider_reference
    having count(*) > 1
  ) d;

  if duplicates > 0 then
    raise exception
      'Cannot enforce uniqueness: % duplicated (provider, provider_reference) pair(s) exist in public.payments. Resolve them first.',
      duplicates;
  end if;
end $$;

drop index if exists public.payments_provider_reference_idx;

create unique index if not exists payments_provider_reference_idx
  on public.payments (provider, provider_reference);
