-- ---------------------------------------------------------------------------
-- CRM pipeline: lead lifecycle, report engagement, packages, orders,
-- fulfilment and follow-ups.
--
-- This migration turns the existing "scan → report" schema into a sales
-- pipeline without changing anything the analysis flow already depends on.
-- Every addition is additive; no existing column changes shape.
--
-- The RLS posture from 0002 is preserved exactly: every new table is
-- RLS-enabled, force-enabled, and revoked from anon/authenticated. The
-- service role behind an authorised server route remains the only way in.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- leads — lifecycle, admin-originated fields, contact governance
-- ---------------------------------------------------------------------------
alter table public.leads
  add column if not exists status            text not null default 'new',
  add column if not exists target_company    text,
  add column if not exists locale_pref       text not null default 'en',
  add column if not exists do_not_contact    boolean not null default false,
  add column if not exists last_contacted_at timestamptz,
  add column if not exists admin_notes       text,
  add column if not exists updated_at        timestamptz not null default now();

-- Pipeline stages, in the order they occur. `lost` and `closed` are terminal.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'leads_status_check'
  ) then
    alter table public.leads add constraint leads_status_check check (
      status in (
        'new', 'cv_received', 'analyzing', 'report_ready', 'report_sent',
        'report_viewed', 'hot_lead', 'checkout_started', 'paid',
        'in_progress', 'ready', 'delivered', 'upsell', 'closed', 'lost'
      )
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'leads_locale_pref_check'
  ) then
    alter table public.leads add constraint leads_locale_pref_check
      check (locale_pref in ('en', 'ar'));
  end if;
end $$;

create index if not exists leads_status_idx     on public.leads (status);
create index if not exists leads_updated_at_idx on public.leads (updated_at desc);

drop trigger if exists leads_set_updated_at on public.leads;
create trigger leads_set_updated_at
  before update on public.leads
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- analyses — report delivery + engagement counters
--
-- The counters are denormalised from report_events on purpose: the admin
-- list renders one row per analysis and must not aggregate an event table
-- per row. report_events stays the audit trail; these are the fast path.
-- ---------------------------------------------------------------------------
alter table public.analyses
  add column if not exists view_count      integer not null default 0
                             check (view_count >= 0),
  add column if not exists first_viewed_at timestamptz,
  add column if not exists last_viewed_at  timestamptz,
  add column if not exists sent_at         timestamptz,
  add column if not exists revoked_at      timestamptz,
  add column if not exists expires_at      timestamptz,
  -- Human-in-the-loop edits (§27). Never overwrites score_breakdown; the
  -- engine output stays intact and overrides are applied at read time.
  add column if not exists admin_overrides jsonb not null default '{}'::jsonb;

create index if not exists analyses_last_viewed_at_idx
  on public.analyses (last_viewed_at desc nulls last);

-- ---------------------------------------------------------------------------
-- report_events — the engagement audit trail
--
-- Deliberately contains no CV content and no free-text from the candidate.
-- `session_id` is a random client-generated id scoped to one browser tab; it
-- distinguishes a return visit from a scroll, and is not an identity.
-- ---------------------------------------------------------------------------
create table if not exists public.report_events (
  id          uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.analyses (id) on delete cascade,
  lead_id     uuid references public.leads (id) on delete cascade,
  event_type  text not null,
  session_id  text,
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),

  constraint report_events_type_check check (
    event_type in (
      'report_created', 'report_sent', 'report_opened', 'report_return_visit',
      'section_viewed', 'before_after_viewed', 'pricing_viewed',
      'package_selected', 'checkout_started', 'payment_completed',
      'upsell_viewed', 'upsell_purchased'
    )
  )
);

create index if not exists report_events_analysis_idx
  on public.report_events (analysis_id, created_at desc);
create index if not exists report_events_lead_idx
  on public.report_events (lead_id, created_at desc);
create index if not exists report_events_type_idx
  on public.report_events (event_type, created_at desc);

-- ---------------------------------------------------------------------------
-- service_packages — pricing lives in the database, never in the UI
-- ---------------------------------------------------------------------------
create table if not exists public.service_packages (
  id             text primary key,
  name           text not null,
  name_ar        text not null,
  tagline        text not null default '',
  tagline_ar     text not null default '',
  price          numeric(10, 2) not null default 0 check (price >= 0),
  compare_at     numeric(10, 2) check (compare_at >= 0),
  currency       text not null default 'SAR',
  features       jsonb not null default '[]'::jsonb,
  features_ar    jsonb not null default '[]'::jsonb,
  cta_label      text not null default '',
  cta_label_ar   text not null default '',
  checkout_url   text,
  is_recommended boolean not null default false,
  is_upsell      boolean not null default false,
  active         boolean not null default true,
  sort_order     integer not null default 0,
  updated_at     timestamptz not null default now()
);

drop trigger if exists service_packages_set_updated_at on public.service_packages;
create trigger service_packages_set_updated_at
  before update on public.service_packages
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- orders — what was bought, and how far fulfilment has got
--
-- Separate from `payments`: an order is the commercial intent (created the
-- moment checkout starts, so an abandoned checkout is visible), while a
-- payment row is the provider's record of money moving.
-- ---------------------------------------------------------------------------
create table if not exists public.orders (
  id                  uuid primary key default gen_random_uuid(),
  lead_id             uuid references public.leads (id) on delete set null,
  analysis_id         uuid references public.analyses (id) on delete set null,
  package_id          text not null references public.service_packages (id),
  amount              numeric(10, 2) not null default 0 check (amount >= 0),
  currency            text not null default 'SAR',
  status              text not null default 'pending',
  fulfillment_status  text not null default 'not_started',
  provider            text,
  provider_reference  text,
  -- Our own reference, echoed to the provider so a webhook can find the order.
  reference           text not null unique,
  checkout_started_at timestamptz,
  paid_at             timestamptz,
  delivered_at        timestamptz,
  admin_notes         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint orders_status_check check (
    status in ('pending', 'paid', 'failed', 'refunded', 'cancelled')
  ),
  constraint orders_fulfillment_check check (
    fulfillment_status in ('not_started', 'in_progress', 'ready', 'delivered')
  )
);

create index if not exists orders_lead_idx     on public.orders (lead_id);
create index if not exists orders_analysis_idx on public.orders (analysis_id);
create index if not exists orders_status_idx   on public.orders (status);
create index if not exists orders_created_idx  on public.orders (created_at desc);
create unique index if not exists orders_provider_reference_idx
  on public.orders (provider, provider_reference)
  where provider_reference is not null;

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- Tie an existing payment row to the order it settled.
alter table public.payments
  add column if not exists order_id uuid references public.orders (id) on delete set null;

create index if not exists payments_order_id_idx on public.payments (order_id);

-- ---------------------------------------------------------------------------
-- deliverables — the finished work handed back to the candidate
--
-- Files live in the private `deliverables` storage bucket and are served
-- only through short-lived signed URLs minted server-side.
-- ---------------------------------------------------------------------------
create table if not exists public.deliverables (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders (id) on delete cascade,
  label        text not null,
  storage_path text,
  external_url text,
  created_at   timestamptz not null default now(),

  constraint deliverables_target_check check (
    storage_path is not null or external_url is not null
  )
);

create index if not exists deliverables_order_idx on public.deliverables (order_id);

-- ---------------------------------------------------------------------------
-- follow_ups — scheduled and manual outreach
--
-- At most one row per (lead, kind), ever. That makes re-running the planner
-- idempotent, and it encodes the rule that matters commercially: nobody
-- receives the same nudge twice, including after one was cancelled — a
-- cancellation is a decision, not a pause.
--
-- The constraint is a plain unique, not a partial index, because the planner
-- inserts with ON CONFLICT DO NOTHING and Postgres can only infer a partial
-- index when the statement repeats its predicate.
-- ---------------------------------------------------------------------------
create table if not exists public.follow_ups (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references public.leads (id) on delete cascade,
  analysis_id uuid references public.analyses (id) on delete set null,
  order_id    uuid references public.orders (id) on delete set null,
  kind        text not null,
  status      text not null default 'pending',
  due_at      timestamptz not null default now(),
  sent_at     timestamptz,
  cancelled_reason text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint follow_ups_kind_check check (
    kind in (
      'report_not_opened', 'report_opened_no_purchase',
      'checkout_abandoned', 'delivery_followup',
      'linkedin_upsell', 'portfolio_upsell'
    )
  ),
  constraint follow_ups_status_check check (
    status in ('pending', 'sent', 'skipped', 'cancelled')
  )
);

create unique index if not exists follow_ups_lead_kind_unique
  on public.follow_ups (lead_id, kind);
create index if not exists follow_ups_due_idx
  on public.follow_ups (status, due_at);

drop trigger if exists follow_ups_set_updated_at on public.follow_ups;
create trigger follow_ups_set_updated_at
  before update on public.follow_ups
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS — identical posture to 0002: closed to every browser-reachable role.
-- ---------------------------------------------------------------------------
alter table public.report_events    enable row level security;
alter table public.service_packages enable row level security;
alter table public.orders           enable row level security;
alter table public.deliverables     enable row level security;
alter table public.follow_ups       enable row level security;

alter table public.report_events    force row level security;
alter table public.service_packages force row level security;
alter table public.orders           force row level security;
alter table public.deliverables     force row level security;
alter table public.follow_ups       force row level security;

revoke all on public.report_events    from anon, authenticated;
revoke all on public.service_packages from anon, authenticated;
revoke all on public.orders           from anon, authenticated;
revoke all on public.deliverables     from anon, authenticated;
revoke all on public.follow_ups       from anon, authenticated;

-- Admin read-through, matching the pattern established in 0002.
grant select on public.orders        to authenticated;
grant select on public.report_events to authenticated;
grant select on public.follow_ups    to authenticated;

drop policy if exists "admin reads orders"        on public.orders;
drop policy if exists "admin reads report_events" on public.report_events;
drop policy if exists "admin reads follow_ups"    on public.follow_ups;

create policy "admin reads orders"
  on public.orders for select to authenticated using (public.is_admin());
create policy "admin reads report_events"
  on public.report_events for select to authenticated using (public.is_admin());
create policy "admin reads follow_ups"
  on public.follow_ups for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Seed the three service tiers.
--
-- Prices are placeholders of 0 deliberately: a package with no price set is
-- treated by the application as "price on request" and never renders a
-- fabricated figure. The owner sets real prices here or from the admin
-- settings page before launch.
-- ---------------------------------------------------------------------------
insert into public.service_packages
  (id, name, name_ar, tagline, tagline_ar, price, currency,
   features, features_ar, cta_label, cta_label_ar,
   is_recommended, is_upsell, sort_order)
values
  (
    'intelligence_review',
    'CV Intelligence Review',
    'مراجعة السيرة الذكية',
    'For candidates who want to understand exactly what needs fixing.',
    'لمن يريد أن يعرف بالضبط ما الذي يحتاج إلى تصحيح.',
    0, 'SAR',
    '["Full intelligence report","ATS compatibility breakdown","Prioritised improvement list","Target-role alignment","Downloadable action plan"]'::jsonb,
    '["التقرير الكامل","تحليل التوافق مع أنظمة التوظيف","قائمة أولويات التحسين","مطابقة الدور المستهدف","خطة عمل قابلة للتحميل"]'::jsonb,
    'Get My Action Plan', 'احصل على خطة العمل',
    false, false, 1
  ),
  (
    'full_transformation',
    'Full CV Transformation',
    'إعادة بناء السيرة الذاتية',
    'Everything in the review, plus the rewrite itself.',
    'كل ما في المراجعة، بالإضافة إلى إعادة الكتابة كاملة.',
    0, 'SAR',
    '["Everything in CV Intelligence Review","Complete CV rewrite","ATS optimisation","Stronger achievement positioning","Rewritten professional summary","Skills optimisation","Professional structure and formatting","Final editable document","Final PDF"]'::jsonb,
    '["كل ما في مراجعة السيرة الذكية","إعادة كتابة السيرة بالكامل","تحسين التوافق مع أنظمة التوظيف","إبراز الإنجازات بشكل أقوى","إعادة صياغة الملخص المهني","تحسين قسم المهارات","هيكلة وتنسيق احترافي","ملف نهائي قابل للتعديل","نسخة PDF نهائية"]'::jsonb,
    'Improve My CV', 'حسِّن سيرتي الذاتية',
    true, false, 2
  ),
  (
    'career_presence',
    'Career Presence',
    'الحضور المهني',
    'Your CV, your LinkedIn and your professional profile, aligned.',
    'سيرتك الذاتية وحسابك على لينكدإن وملفك المهني، متناسقة.',
    0, 'SAR',
    '["Everything in Full CV Transformation","LinkedIn profile optimisation","Headline rewrite","About section rewrite","Experience positioning","Personal branding guidance","Optional personal profile page"]'::jsonb,
    '["كل ما في إعادة بناء السيرة","تحسين ملف لينكدإن","إعادة صياغة العنوان المهني","إعادة كتابة قسم نبذة عني","تموضع الخبرات","إرشاد للعلامة الشخصية","صفحة ملف شخصي اختيارية"]'::jsonb,
    'Build My Career Presence', 'ابنِ حضوري المهني',
    false, false, 3
  )
on conflict (id) do update set
  name        = excluded.name,
  name_ar     = excluded.name_ar,
  tagline     = excluded.tagline,
  tagline_ar  = excluded.tagline_ar,
  features    = excluded.features,
  features_ar = excluded.features_ar,
  updated_at  = now();
