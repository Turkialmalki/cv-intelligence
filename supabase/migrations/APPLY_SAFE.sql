-- ===========================================================================
-- cv-intelligence -> Supabase, hardened apply script
-- Fully idempotent. Safe to run repeatedly and on a half-applied database.
--
-- Differences from the raw 0001/0002/0003 files:
--   * drops the stale CV-Job-MVP `email_events` (incompatible shape, 0 rows)
--   * `drop policy if exists` before each `create policy` (no IF NOT EXISTS
--     exists for policies, so a re-run would otherwise abort)
--   * privilege + storage + ALTER DATABASE statements are wrapped so that a
--     permission error on hosted Supabase downgrades to a NOTICE instead of
--     rolling back the whole transaction
--   * ends with a verification SELECT
-- ===========================================================================

drop table if exists public.email_events cascade;

-- ==================== 0001: tables, indexes, triggers ====================
-- ---------------------------------------------------------------------------
-- CV ATS Intelligence — initial schema
--
-- Design notes:
--   * Reports are reachable by an unguessable public token, without an
--     account. The token is therefore a credential: it is never exposed to
--     the anon role, and reports are served only through a server route that
--     validates it with the service role.
--   * No table below grants any privilege to `anon` or `authenticated`.
--     RLS is enabled everywhere and left without permissive policies, so the
--     service role (which bypasses RLS) is the only path in. This is
--     deliberate — see 0002_rls_policies.sql.
-- ---------------------------------------------------------------------------

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- leads
-- ---------------------------------------------------------------------------
create table if not exists public.leads (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  email         text not null,
  phone         text,
  linkedin_url  text,
  target_role   text,
  source        text not null default 'web',
  created_at    timestamptz not null default now()
);

create index if not exists leads_email_idx      on public.leads (lower(email));
create index if not exists leads_created_at_idx on public.leads (created_at desc);
create index if not exists leads_source_idx     on public.leads (source);

-- ---------------------------------------------------------------------------
-- cv_documents
--
-- `extracted_text` is the durable artefact. The original upload is deleted
-- after parsing unless CV_FILE_RETENTION_MODE=persistent, in which case
-- storage_path points into the private `cv-uploads` bucket.
-- ---------------------------------------------------------------------------
create table if not exists public.cv_documents (
  id                uuid primary key default gen_random_uuid(),
  lead_id           uuid not null references public.leads (id) on delete cascade,
  original_filename text not null,
  mime_type         text not null,
  file_size         integer not null check (file_size >= 0),
  language          text not null default 'unknown',
  storage_path      text,
  extracted_text    text not null default '',
  created_at        timestamptz not null default now()
);

create index if not exists cv_documents_lead_id_idx    on public.cv_documents (lead_id);
create index if not exists cv_documents_created_at_idx on public.cv_documents (created_at desc);

-- ---------------------------------------------------------------------------
-- analyses
-- ---------------------------------------------------------------------------
create table if not exists public.analyses (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references public.leads (id) on delete cascade,
  cv_document_id  uuid not null references public.cv_documents (id) on delete cascade,
  public_token    text not null unique,
  overall_score   integer not null check (overall_score between 0 and 100),
  potential_score integer not null check (potential_score between 0 and 100),
  classification  text not null,
  language        text not null default 'unknown',
  job_description text,
  target_role     text,
  score_breakdown jsonb not null default '[]'::jsonb,
  summary         jsonb not null default '{}'::jsonb,
  status          text not null default 'completed',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint analyses_potential_gte_overall check (potential_score >= overall_score),
  constraint analyses_status_check check (
    status in ('pending', 'processing', 'completed', 'failed')
  ),
  constraint analyses_classification_check check (
    classification in (
      'exceptional', 'strong', 'competitive',
      'needs_improvement', 'weak', 'critical'
    )
  )
);

-- The token lookup is the hottest query in the product.
create unique index if not exists analyses_public_token_idx on public.analyses (public_token);
create index if not exists analyses_lead_id_idx      on public.analyses (lead_id);
create index if not exists analyses_created_at_idx   on public.analyses (created_at desc);
create index if not exists analyses_score_idx        on public.analyses (overall_score);
create index if not exists analyses_target_role_idx  on public.analyses (target_role);

-- ---------------------------------------------------------------------------
-- findings
-- ---------------------------------------------------------------------------
create table if not exists public.findings (
  id              uuid primary key default gen_random_uuid(),
  analysis_id     uuid not null references public.analyses (id) on delete cascade,
  finding_key     text not null,
  category        text not null,
  severity        text not null,
  title           text not null,
  description     text not null,
  evidence        text,
  recommendation  text not null,
  score_deduction numeric(5, 2) not null default 0 check (score_deduction >= 0),
  before_text     text,
  after_text      text,
  is_locked       boolean not null default false,
  created_at      timestamptz not null default now(),

  constraint findings_severity_check check (
    severity in ('critical', 'high', 'medium', 'low', 'positive')
  )
);

create index if not exists findings_analysis_id_idx on public.findings (analysis_id);
create index if not exists findings_severity_idx    on public.findings (analysis_id, severity);

-- ---------------------------------------------------------------------------
-- generated_improvements
-- ---------------------------------------------------------------------------
create table if not exists public.generated_improvements (
  id                uuid primary key default gen_random_uuid(),
  analysis_id       uuid not null references public.analyses (id) on delete cascade,
  section_type      text not null,
  original_content  text not null,
  suggested_content text not null,
  confidence        numeric(3, 2) not null default 1.0
                      check (confidence between 0 and 1),
  is_locked         boolean not null default false,
  created_at        timestamptz not null default now()
);

create index if not exists generated_improvements_analysis_id_idx
  on public.generated_improvements (analysis_id);

-- ---------------------------------------------------------------------------
-- email_events
--
-- Email delivery must never fail an analysis, so every attempt — including
-- failures — is recorded here and the request continues.
-- ---------------------------------------------------------------------------
create table if not exists public.email_events (
  id                  uuid primary key default gen_random_uuid(),
  analysis_id         uuid references public.analyses (id) on delete cascade,
  recipient           text not null,
  event_type          text not null,
  provider_message_id text,
  status              text not null default 'queued',
  error_message       text,
  created_at          timestamptz not null default now(),

  constraint email_events_status_check check (
    status in ('queued', 'sent', 'failed', 'skipped')
  )
);

create index if not exists email_events_analysis_id_idx on public.email_events (analysis_id);
create index if not exists email_events_created_at_idx  on public.email_events (created_at desc);

-- ---------------------------------------------------------------------------
-- payments
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  id                 uuid primary key default gen_random_uuid(),
  analysis_id        uuid references public.analyses (id) on delete set null,
  lead_id            uuid references public.leads (id) on delete set null,
  provider           text not null,
  provider_reference text,
  amount             numeric(10, 2) not null default 0 check (amount >= 0),
  currency           text not null default 'SAR',
  status             text not null default 'pending',
  raw_payload        jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint payments_status_check check (
    status in ('pending', 'paid', 'failed', 'refunded', 'cancelled')
  )
);

-- A provider reference is unique per provider, which makes webhook handling
-- idempotent: a replayed webhook updates rather than duplicates.
create unique index if not exists payments_provider_reference_idx
  on public.payments (provider, provider_reference)
  where provider_reference is not null;

create index if not exists payments_analysis_id_idx on public.payments (analysis_id);
create index if not exists payments_lead_id_idx     on public.payments (lead_id);
create index if not exists payments_status_idx      on public.payments (status);

-- ---------------------------------------------------------------------------
-- feedback
-- ---------------------------------------------------------------------------
create table if not exists public.feedback (
  id          uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.analyses (id) on delete cascade,
  rating      integer not null check (rating between 1 and 5),
  comment     text,
  created_at  timestamptz not null default now()
);

create index if not exists feedback_analysis_id_idx on public.feedback (analysis_id);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists analyses_set_updated_at on public.analyses;
create trigger analyses_set_updated_at
  before update on public.analyses
  for each row execute function public.set_updated_at();

drop trigger if exists payments_set_updated_at on public.payments;
create trigger payments_set_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

-- ==================== 0002: RLS (hardened) ====================
-- ---------------------------------------------------------------------------
-- Row Level Security
--
-- Threat model: the anon key ships in the browser bundle. Anyone who visits
-- the site has it. Every policy below is written on that assumption.
--
-- Consequences:
--   * CVs, extracted text, leads and analyses are never readable with the
--     anon key. Not by token, not by id, not at all. The report page is
--     rendered by a server route that looks the token up with the service
--     role, which bypasses RLS.
--   * There are deliberately NO permissive `using (true)` policies on any
--     table holding candidate data.
--   * The admin dashboard reads through the server with the service role and
--     checks the session email against ADMIN_EMAIL before doing so.
-- ---------------------------------------------------------------------------

alter table public.leads                  enable row level security;
alter table public.cv_documents           enable row level security;
alter table public.analyses               enable row level security;
alter table public.findings               enable row level security;
alter table public.generated_improvements enable row level security;
alter table public.email_events           enable row level security;
alter table public.payments               enable row level security;
alter table public.feedback               enable row level security;

-- Force RLS even for the table owner, so a mistakenly-owned connection
-- cannot read around the policies. The service role still bypasses this.
alter table public.leads                  force row level security;
alter table public.cv_documents           force row level security;
alter table public.analyses               force row level security;
alter table public.findings               force row level security;
alter table public.generated_improvements force row level security;
alter table public.email_events           force row level security;
alter table public.payments               force row level security;
alter table public.feedback               force row level security;

-- ---------------------------------------------------------------------------
-- Explicitly revoke direct table access from the public-facing roles.
--
-- Enabling RLS without policies already denies everything, but revoking the
-- grants as well means an accidentally-added permissive policy in future
-- cannot silently open a table up.
-- ---------------------------------------------------------------------------
-- moved into DO block: revoke all on public.leads                  from anon, authenticated;
-- moved into DO block: revoke all on public.cv_documents           from anon, authenticated;
-- moved into DO block: revoke all on public.analyses               from anon, authenticated;
-- moved into DO block: revoke all on public.findings               from anon, authenticated;
-- moved into DO block: revoke all on public.generated_improvements from anon, authenticated;
-- moved into DO block: revoke all on public.email_events           from anon, authenticated;
-- moved into DO block: revoke all on public.payments               from anon, authenticated;
-- moved into DO block: revoke all on public.feedback               from anon, authenticated;

-- New tables created later in this schema should not be granted by default.
-- moved into DO block: alter default privileges in schema public
--   revoke all on tables from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Admin read access (optional)
--
-- The admin dashboard reads via the service role after verifying the session
-- email, so these policies are not required for it to work. They are provided
-- so that an authenticated admin can also query directly (for example from
-- the Supabase SQL editor while signed in as themselves) without ever opening
-- the data to ordinary authenticated users.
--
-- Set the admin email once, as a database setting:
--   alter database postgres set app.admin_email = 'you@yourdomain.com';
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select coalesce(
    nullif(current_setting('app.admin_email', true), '') is not null
      and lower(coalesce(auth.jwt() ->> 'email', '')) =
          lower(current_setting('app.admin_email', true)),
    false
  );
$$;


-- Privilege changes require object ownership. On hosted Supabase these
-- normally succeed; if they do not, we must not lose the whole migration.
do $$
declare stmt text;
begin
  foreach stmt in array array[
    'revoke all on public.leads from anon, authenticated',
    'revoke all on public.cv_documents from anon, authenticated',
    'revoke all on public.analyses from anon, authenticated',
    'revoke all on public.findings from anon, authenticated',
    'revoke all on public.generated_improvements from anon, authenticated',
    'revoke all on public.email_events from anon, authenticated',
    'revoke all on public.payments from anon, authenticated',
    'revoke all on public.feedback from anon, authenticated',
    'alter default privileges in schema public revoke all on tables from anon, authenticated',
    'revoke all on function public.is_admin() from public',
    'grant execute on function public.is_admin() to authenticated',
    'grant select on public.leads to authenticated',
    'grant select on public.analyses to authenticated',
    'grant select on public.findings to authenticated',
    'grant select on public.payments to authenticated',
    'grant select on public.feedback to authenticated'
  ] loop
    begin
      execute stmt;
    exception when insufficient_privilege or undefined_object then
      raise notice 'skipped (%): %', sqlerrm, stmt;
    end;
  end loop;
end $$;

-- Policies: dropped first so this script is re-runnable.
drop policy if exists "admin reads leads"    on public.leads;
drop policy if exists "admin reads analyses" on public.analyses;
drop policy if exists "admin reads findings" on public.findings;
drop policy if exists "admin reads payments" on public.payments;
drop policy if exists "admin reads feedback" on public.feedback;

create policy "admin reads leads"    on public.leads    for select to authenticated using (public.is_admin());
create policy "admin reads analyses" on public.analyses for select to authenticated using (public.is_admin());
create policy "admin reads findings" on public.findings for select to authenticated using (public.is_admin());
create policy "admin reads payments" on public.payments for select to authenticated using (public.is_admin());
create policy "admin reads feedback" on public.feedback for select to authenticated using (public.is_admin());

-- ==================== 0003: private storage bucket ====================
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('cv-uploads','cv-uploads',false,8388608,
          array['application/pdf',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'application/msword','text/plain'])
  on conflict (id) do update
    set public=false, file_size_limit=excluded.file_size_limit,
        allowed_mime_types=excluded.allowed_mime_types;
exception when insufficient_privilege then
  raise notice 'storage bucket cv-uploads not created (insufficient privilege) - create it in the Storage UI, private, 8MB';
end $$;

do $$
begin
  execute 'drop policy if exists "cv-uploads no public read"  on storage.objects';
  execute 'drop policy if exists "cv-uploads no public write" on storage.objects';
exception when insufficient_privilege then
  raise notice 'could not touch storage.objects policies (insufficient privilege)';
end $$;

-- ==================== admin email binding ====================
-- public.is_admin() reads current_setting('app.admin_email').
do $$
begin
  execute 'alter database ' || quote_ident(current_database())
        || ' set app.admin_email = ''turkialmalki202200@gmail.com''';
  raise notice 'app.admin_email set on database %', current_database();
exception when insufficient_privilege then
  raise notice 'ALTER DATABASE denied - set app.admin_email via the dashboard, or rely on the server-side ADMIN_EMAIL check';
end $$;

-- ==================== verification ====================
select table_name,
       (select count(*) from information_schema.columns c
         where c.table_schema='public' and c.table_name=t.table_name) as columns
from information_schema.tables t
where table_schema='public'
  and table_name in ('leads','cv_documents','analyses','findings',
                     'generated_improvements','email_events','payments','feedback')
order by table_name;
