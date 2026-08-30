-- ---------------------------------------------------------------------------
-- Career previews: the LinkedIn-lead → personalised preview → offer funnel.
--
-- This sits alongside the existing CV analysis flow rather than replacing it.
-- An `analysis` is what a candidate gets after uploading their CV; a
-- `career_preview` is what a *prospect* is sent before they have given us
-- anything at all. They share the lead, the order and the payment tables, so
-- revenue reporting stays in one place.
--
-- RLS posture is identical to 0002/0005: enabled, forced, revoked from
-- anon/authenticated. The service role behind an authorised route is the only
-- way in.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- leads — a lead can now start life as nothing but a LinkedIn URL.
--
-- `email` stays NOT NULL and is written as '' when unknown, rather than being
-- relaxed to nullable: every existing query, type and admin view treats it as
-- a string, and an empty string already reads as "not provided" everywhere it
-- is rendered. The send paths check for it explicitly.
-- ---------------------------------------------------------------------------
alter table public.leads
  add column if not exists linkedin_slug text;

create index if not exists leads_linkedin_slug_idx
  on public.leads (linkedin_slug)
  where linkedin_slug is not null;

-- ---------------------------------------------------------------------------
-- career_previews
--
-- Everything the pipeline produced for one prospect, in the shape the
-- application already validates with zod. The JSON columns are deliberate:
-- these documents are read whole, by one page and one admin view, and never
-- queried across. The two things that *are* queried across — the presence
-- score and the status — are real columns.
--
-- `public_token` is the credential, exactly as `analyses.public_token` is.
-- ---------------------------------------------------------------------------
create table if not exists public.career_previews (
  id                uuid primary key default gen_random_uuid(),
  lead_id           uuid not null references public.leads (id) on delete cascade,
  public_token      text not null unique,

  status            text not null default 'processing',
  -- Which adapter resolved the profile, and any detail worth showing the
  -- operator ("cv", "manual paste", the third-party vendor's name).
  source            text not null default 'manual',
  source_detail     text,
  linkedin_url      text,
  locale            text not null default 'en',

  profile           jsonb not null default '{}'::jsonb,
  analysis          jsonb not null default '{}'::jsonb,
  intelligence      jsonb not null default '{}'::jsonb,
  offer             jsonb not null default '{}'::jsonb,
  outreach          jsonb not null default '{}'::jsonb,
  quality           jsonb not null default '{}'::jsonb,

  presence_score    integer check (presence_score between 0 and 100),
  conversion_score  integer check (conversion_score between 0 and 100),

  view_count        integer not null default 0 check (view_count >= 0),
  first_viewed_at   timestamptz,
  last_viewed_at    timestamptz,
  sent_at           timestamptz,
  revoked_at        timestamptz,
  expires_at        timestamptz,

  -- AI cost control (§21). Zero for a preview produced deterministically,
  -- which is the default configuration.
  ai_provider       text not null default 'none',
  ai_model          text,
  estimated_ai_cost numeric(10, 6) not null default 0 check (estimated_ai_cost >= 0),
  processing_ms     integer,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint career_previews_status_check check (
    status in ('processing', 'ready', 'needs_review', 'failed', 'archived')
  ),
  constraint career_previews_locale_check check (locale in ('en', 'ar'))
);

create unique index if not exists career_previews_token_idx
  on public.career_previews (public_token);
create index if not exists career_previews_lead_idx
  on public.career_previews (lead_id, created_at desc);
create index if not exists career_previews_status_idx
  on public.career_previews (status, created_at desc);

drop trigger if exists career_previews_set_updated_at on public.career_previews;
create trigger career_previews_set_updated_at
  before update on public.career_previews
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- career_events — engagement on a preview.
--
-- Separate from report_events because that table's analysis_id is NOT NULL
-- and a preview has no analysis. Same discipline: a closed event vocabulary,
-- no free text, no CV content, and a session id that is a random per-tab
-- string rather than an identity.
-- ---------------------------------------------------------------------------
create table if not exists public.career_events (
  id          uuid primary key default gen_random_uuid(),
  preview_id  uuid not null references public.career_previews (id) on delete cascade,
  lead_id     uuid references public.leads (id) on delete cascade,
  event_type  text not null,
  session_id  text,
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),

  constraint career_events_type_check check (
    event_type in (
      'lead_created', 'profile_resolved', 'analysis_completed',
      'preview_generated', 'preview_sent',
      'preview_opened', 'preview_returned',
      'headline_viewed', 'transformation_viewed', 'portfolio_preview_viewed',
      'offer_viewed', 'pricing_viewed',
      'checkout_started', 'payment_completed'
    )
  )
);

create index if not exists career_events_preview_idx
  on public.career_events (preview_id, created_at desc);
create index if not exists career_events_lead_idx
  on public.career_events (lead_id, created_at desc);
create index if not exists career_events_type_idx
  on public.career_events (event_type, created_at desc);

-- ---------------------------------------------------------------------------
-- orders — an order can now originate from a preview rather than an analysis.
-- ---------------------------------------------------------------------------
alter table public.orders
  add column if not exists preview_id uuid
    references public.career_previews (id) on delete set null;

create index if not exists orders_preview_idx on public.orders (preview_id);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.career_previews enable row level security;
alter table public.career_events   enable row level security;

alter table public.career_previews force row level security;
alter table public.career_events   force row level security;

revoke all on public.career_previews from anon, authenticated;
revoke all on public.career_events   from anon, authenticated;

grant select on public.career_previews to authenticated;
grant select on public.career_events   to authenticated;

drop policy if exists "admin reads career_previews" on public.career_previews;
drop policy if exists "admin reads career_events"   on public.career_events;

create policy "admin reads career_previews"
  on public.career_previews for select to authenticated using (public.is_admin());
create policy "admin reads career_events"
  on public.career_events for select to authenticated using (public.is_admin());
