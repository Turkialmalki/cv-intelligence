# CV Intelligence

A personalised CV analysis and sales platform. It turns an inbound LinkedIn
conversation into a paying customer: the admin adds a lead and uploads their
CV, the engine scores it, and the candidate receives a private, personalised
report that shows what is holding their CV back, proves it can be fixed using
their own words, and lets them buy the fix — in English or Arabic.

There are two ways in:

**Admin-originated (the primary flow).** Add lead → upload CV → analyse →
review and edit → send report → watch engagement → take payment → deliver →
upsell. Everything is tracked in a pipeline at `/admin`.

**Self-service.** Anyone can upload a CV at `/scan` and get the same report.
Those leads land in the same pipeline, so there is one board rather than two.

---

## What makes this trustworthy

Three constraints shaped most of the technical decisions here:

**The scoring engine is deterministic, not an LLM.** All 100 points come from
a pure TypeScript engine with configurable weights. The same CV always
produces the same score. AI enrichment exists behind an interface but ships
disabled, and the entire test suite runs without it.

**Nothing is ever fabricated.** The before/after rewrites only reorder, tidy
and re-frame the candidate's own words. Where a metric is missing, the output
inserts a visible placeholder asking for the real number — never an invented
one. Tests assert that every digit in an "after" already existed in the
"before".

**It never claims to be a real ATS.** The product is positioned as an *ATS
Readiness Score*, simulated against common parsing, readability, structure and
matching criteria. It never claims to be the score Workday, Greenhouse or
Taleo would give.

**The potential score is an estimate, and says so.** It is derived from the
findings the engine actually detected, damped so a CV with forty points of
problems is not promised the nineties, capped below 100, and shown as a band
rather than a single promised number. Every point of the improvement is
itemised by category, and the itemisation sums to exactly the headline figure
— a test asserts it.

**Conversion without dark patterns.** No countdowns, no fake scarcity, no
invented testimonials, no "98% chance of passing ATS". The locked before/after
cards still show the candidate's real "before" line: what is withheld is the
rewriting work, not the diagnosis. A CV that does not need a rewrite is told
so and pointed at the cheaper tier.

---

## Stack

Next.js 15 (App Router) · TypeScript strict · Supabase (Postgres/Auth/Storage)
· Resend · Zod · Framer Motion · lucide-react · Tailwind · Vitest · Vercel

---

## Local setup

```bash
pnpm install
cp .env.example .env.local   # fill in the values below
pnpm dev
```

This project uses **pnpm**, pinned via the `packageManager` field so Vercel and
Corepack install the same version. pnpm blocks dependency build scripts by
default; the ones this project needs are approved explicitly in
`pnpm-workspace.yaml`, with a note on each saying why. `canvas` is deliberately
declined — it is an optional dependency of `unpdf` for rasterising PDF pages,
which this app never does, and approving it would require cairo and pango on
every machine that installs the project.

The app runs without Supabase configured — you can upload a CV and see the
full scan and score. Persistence and the `/r/[token]` report page require
Supabase, because a report that cannot be stored cannot be revisited.

```bash
pnpm lint      # ESLint
pnpm test      # Vitest — 190 tests
pnpm build     # production build
pnpm typecheck # tsc --noEmit
pnpm inspect   # inspect real CVs (see below)
pnpm check:db  # does the live database match this build?
```

### Inspecting real CVs

The most valuable debugging tool in the repo. It prints exactly what the
parser extracted, what the engine scored, and every finding:

```bash
pnpm inspect                        # every file in tests/fixtures/real-cvs/
pnpm inspect path/to/cv.pdf      # one file
pnpm inspect --text              # also dump the extracted text
pnpm inspect --summary           # comparison table across all fixtures
pnpm inspect --jd path/to/jd.txt # score against a job description
```

Drop any `.pdf`, `.docx` or `.txt` into `tests/fixtures/real-cvs/` and it is
picked up automatically by both the harness and the smoke tests. The tests
assert invariants and *relative* ordering only — never absolute scores — so
the fixture set can grow without breaking the suite.

---

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Public anon key (safe in the browser) |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | **Server only.** Never prefix with `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_APP_URL` | yes | Public origin, no trailing slash. Every emailed report link is built from it |
| `NEXT_PUBLIC_BASE_PATH` | no | Serve at a sub-path, e.g. `cv-intelligence` for `yourdomain.com/cv-intelligence` |
| `RESEND_API_KEY` | for email | Resend API key. Without it, analysis still works; sends are logged as `skipped` |
| `RESEND_FROM_EMAIL` | for email | e.g. `CV Intelligence <reports@yourdomain.com>` |
| `ADMIN_EMAIL` | for `/admin` | The only email allowed into the dashboard |
| `NEXT_PUBLIC_CV_SERVICE_CHECKOUT_URL` | for selling | Fallback checkout link, for packages with no `checkout_url` of their own |
| `CRON_SECRET` | for automation | Protects `/api/cron/follow-ups`. Without it, automatic follow-ups are off |
| `PAYMENT_PROVIDER` | no | `manual` (default), or a provider adapter you add |
| `PAYMENT_WEBHOOK_SECRET` | for webhooks | Without it the webhook rejects everything, by design |
| `CV_AI_PROVIDER` | no | `none` (default). The product is complete without AI |
| `CV_FILE_RETENTION_MODE` | no | `temporary` (default) deletes the original after parsing |
| `RATE_LIMIT_MAX` | no | Analyses per IP per window (default 5) |
| `RATE_LIMIT_WINDOW_MS` | no | Window length (default 1 hour) |

---

## Supabase setup — manual steps

1. Create a project at [supabase.com](https://supabase.com).
2. **Settings → API**: copy the Project URL, the `anon` key and the
   `service_role` key into your env.
3. **SQL Editor**: run the migrations in order:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_policies.sql`
   - `supabase/migrations/0003_storage.sql`
   - `supabase/migrations/0004_admin_email_config.sql`
   - `supabase/migrations/0005_crm_pipeline.sql` — pipeline, orders, packages
   - `supabase/migrations/0006_deliverables_storage.sql`

   Every migration is idempotent and safe to re-run.
4. *(Optional, for direct SQL access as admin)* set the admin email at the
   database level:
   ```sql
   alter database postgres set app.admin_email = 'you@yourdomain.com';
   ```
5. **Authentication → Users → Add user**: create your admin user with the
   same email as `ADMIN_EMAIL`, and set a password. This is the account you
   sign in to `/admin` with.
6. *(Optional)* **Authentication → Providers → Email**: disable public
   sign-ups so nobody else can create accounts on your project.

### A note on the security model

The anon key ships in the browser bundle, so it is treated as public. **No
table containing candidate data grants anything to `anon` or `authenticated`,
and there are no permissive `USING (true)` policies anywhere.** Reports are
served only through a server route that resolves the public token with the
service role. Raw CV text (`cv_documents`) is not readable even by an admin
session — only by the server.

Report tokens are 32 characters of cryptographically random data (~157 bits),
never sequential ids. They are the only credential protecting a report, so
report pages are served `no-store` and `noindex`.

---

## The career funnel (LinkedIn lead → preview → offer)

A second funnel alongside the CV flow, sharing its leads, orders, payments and
follow-ups. The CV flow serves people who came to you; this one serves people
you approached.

```
LinkedIn URL → CareerProfile → Career Presence → Preview → Outreach
             → Engagement → Offer → Checkout → Customer
```

### The operator workflow

1. Open `/admin/leads`.
2. Paste the LinkedIn profile URL. Open the profile in another tab, select
   all, copy, paste into **Profile text**.
3. Press **Generate**, then **Copy message** and send it.

That is the whole loop, and step 2's copy-paste is the only manual work.
Everything after the prospect opens the link — tracking, scoring, the offer,
checkout — happens without you.

### Why the profile has to be pasted

There is no LinkedIn API at any tier that returns a third party's profile from
a URL. Their own APIs only return the profile of the member who authorised
your app, and under the default scopes that is a name and an email, not a
career history. Every "profile URL in, JSON out" service is therefore either
scraping or reselling licensed data — LinkedIn sued the best-known one in
January 2025 and it shut down that July.

So the acquisition layer is an adapter chain
(`src/lib/career/sources/`) that tries, in order: an approved LinkedIn
capability, a configured third-party provider, the pasted profile, an uploaded
CV, and a CV already on file. Only the last three are on by default, and the
pasted profile is the one that actually runs. Its cleanup step — removing
LinkedIn's doubled DOM labels, interface chrome and connection counts, and
rebuilding each role into one header — is what makes ten seconds of copying
produce a profile as rich as a CV.

If you hold a contract with a data vendor whose terms permit this use, set
`PROFILE_PROVIDER_URL`, `PROFILE_PROVIDER_API_KEY` and
`PROFILE_PROVIDER_TERMS_ACK=true` and the chain will use it first.

### Career presence, and the gap that sells

The preview does not reuse the ATS engine. That engine answers "will software
parse this document", which is the wrong question for someone who has not sent
you a document. `CareerPresenceAnalysis` scores eight dimensions —
positioning, experience presentation, achievement strength, search visibility,
career narrative, seniority communication, credibility, completeness — and
then computes two separate indices:

- **strength** — what the career actually is: tenure, level, ownership,
  domain depth, credentials. It never looks at wording.
- **presentation** — how clearly that comes across.

The difference between them is the commercial opportunity, and it is what the
preview leads with. Someone at 88 strength and 79 presentation is told they
need very little; someone at 65 and 31 is shown exactly where the 34 points
went.

### No invented facts

Enforced mechanically, not by instruction. Every generated claim is checked
against a corpus of the person's own lines before a preview can be published:

- a rewrite may only contain words from the original plus a fixed list of
  replacement verbs — so an invented technology, employer or responsibility is
  impossible by construction;
- no number may appear in a rewrite that was not in the original;
- every segment of a proposed headline carries the evidence it came from, and
  a seniority level is only ever used if the person has held a title carrying
  it;
- employer names, job titles, dates and achievements must all trace back to
  the source.

A preview that fails any of these is stored as `needs_review`, is not
reachable by the prospect, and tells you which check failed. See
`src/lib/career/quality.ts`.

### AI cost control

The whole funnel is deterministic and runs at zero marginal cost. Setting
`CAREER_AI_PROVIDER=anthropic` adds exactly **one** model call per lead, made
after the analysis is already complete and verified — it edits prose and
cannot produce findings. Every field it returns goes through the same
containment checks and is discarded if it introduces anything, so the worst
case is output no better than the deterministic version. Provider, model,
token counts, estimated cost and processing time are recorded on each preview,
and `/admin/leads` shows revenue per lead against AI cost per lead.

### Lead conversion score

Internal only, never shown to a prospect, and additive so a `HOT` badge can
always be explained. Fit signals (source intent, the strength/presentation
gap, career strength, offer fit) are worth about a third; behaviour is worth
the rest, because a mediocre-fit prospect who opened the preview three times
is a better use of an hour than a perfect-fit prospect who never opened it.
The breakdown is shown next to the score on the lead's page.

### Follow-ups and consent

A cold prospect approached on LinkedIn never gave you an email address or
permission to use one, so nothing is queued for them — you get a written
follow-up message to send by hand on the channel the conversation is already
on. Automatic email is queued only for leads who entered your own funnel and
handed over an address, and the existing do-not-contact rules apply
unchanged. Nothing here automates LinkedIn messaging.

---

## The pipeline

### Lead lifecycle

`new → cv_received → analyzing → report_ready → report_sent → report_viewed →
hot_lead → checkout_started → paid → in_progress → ready → delivered → upsell`
plus the terminal `closed` and `lost`.

Automatic transitions only ever move a lead **forwards**, and never out of a
terminal state — a paying customer who reopens their report does not become a
prospect again. An explicit change by the admin is authoritative and may move
a lead in either direction. The ordering lives in `src/lib/crm/status.ts` and
is shared by the database constraint, the admin UI and the follow-up engine.

### Lead temperature

A small additive model, deliberately not machine learning, so that a `HOT`
badge can always be explained:

| Signal | Points |
| --- | --- |
| Report opened once | +1 |
| Report opened 2–3 times | +2 |
| Report opened 4+ times | +3 |
| Viewed pricing | +2 |
| Started checkout | +4 |
| Returned after 24 hours | +2 |

`≥6` is hot, `≥3` is warm. A paid order short-circuits to `converted`. The
admin view lists the individual signals next to the badge.

### Report engagement

The report page sends a small beacon to `/api/report/[token]/events`. The
event type is a closed enum, the metadata schema is `strict`, and only the
events a browser can legitimately observe are accepted — a client cannot
assert `payment_completed`. Nothing tracked contains CV content or free text.

### Service packages and pricing

Prices live in the `service_packages` table, never in the UI. **A package
whose price is still `0` renders "price on request" and a contact CTA rather
than a fabricated figure or a checkout that cannot complete**, so the seeded
tiers are safe to deploy before you have decided what to charge:

```sql
update public.service_packages
   set price = 199, currency = 'SAR'
 where id = 'full_transformation';
```

Optionally give a tier its own hosted checkout with `checkout_url`; otherwise
`NEXT_PUBLIC_CV_SERVICE_CHECKOUT_URL` is used. Either way the order reference
travels with the buyer as `?ref=`.

### Orders

An order is created the moment a checkout starts, which is what makes an
abandoned checkout visible at all. The amount is read from the database, never
from the request — a price arriving from the browser is a price the buyer
chose. Orders are separate from `payments`: an order is the commercial intent,
a payment row is the provider's record of money moving.

### Follow-ups

`src/lib/followups/engine.ts` decides what should be sent; the repository
decides whether it already has been. The rules:

| Nudge | Sent after |
| --- | --- |
| Report sent, never opened | 2 days |
| Opened, no purchase | 3 days after first open |
| Checkout abandoned | 1 day |
| LinkedIn upsell | 3 days after a delivered CV transformation |
| Portfolio upsell | 10 days after a delivered Career Presence |
| Post-delivery check-in | 7 days |

A lead marked do-not-contact is never planned for anything, and marking one
cancels everything already queued. A paid lead stops receiving sales nudges
entirely. At most one of each kind per lead, ever — enforced by a unique
constraint, so re-running the planner is idempotent.

Sending is manual from `/admin` by default. To automate it, set `CRON_SECRET`;
`vercel.json` already schedules `/api/cron/follow-ups` daily at 09:00 UTC. The
endpoint fails closed and caps each run at 25 sends, so a backlog drains over
several runs rather than all at once.

### Human in the loop

The admin can edit what the candidate sees — the recommendation text, which
package it points at, the score (with a required justification), and which
findings to suppress. **Edits are stored separately in `admin_overrides` and
applied at read time; the engine's own output is never overwritten**, so every
edit is reversible and the original analysis stays auditable.

---

## Resend setup — manual steps

1. Create an account at [resend.com](https://resend.com).
2. **Domains → Add Domain**, then add the DNS records it gives you (SPF,
   DKIM, and ideally DMARC) at your DNS provider. Wait for verification —
   without it, mail lands in spam.
3. **API Keys → Create API Key**, with send permission. Copy it to
   `RESEND_API_KEY`.
4. Set `RESEND_FROM_EMAIL` to an address on the verified domain.

Email failure never fails an analysis. Every attempt — including failures —
is recorded in `email_events`, and the user still gets their report.

For testing before a domain is verified, Resend's `onboarding@resend.dev`
sender works but can only deliver to your own account email.

---

## Vercel deployment

1. Push to GitHub (already configured: `Turkialmalki/cv-intelligence`).
2. Import the repo at [vercel.com/new](https://vercel.com/new). Framework
   preset and build settings are detected automatically.
3. **Settings → Environment Variables**: add every variable from the table
   above for Production (and Preview, if you want previews to work).
   - Set `NEXT_PUBLIC_APP_URL` to your real domain, e.g.
     `https://cv.yourdomain.com`. Do not leave it as localhost — it is what
     emailed report links point at.
4. Deploy.
5. *(Optional)* **Settings → Domains**: add your custom domain, then update
   `NEXT_PUBLIC_APP_URL` and redeploy.

Routes that parse PDF/DOCX declare `runtime = "nodejs"` — they cannot run on
Edge. Analysis of a real 2-page PDF completes in well under a second.

### Serving at a sub-path

To run at `turkialmalki.com/cv-intelligence`, set `NEXT_PUBLIC_BASE_PATH` to
`cv-intelligence`. Next rewrites its own links and assets; hand-built URLs go
through `getAppUrl()` in `src/lib/appUrl.ts`, which reads the same variable,
so emailed report links pick up the prefix too. If `NEXT_PUBLIC_APP_URL`
already contains the sub-path, it is not appended twice.

### Security headers

Set in `next.config.mjs` and applied to every response: `nosniff`,
`X-Frame-Options: DENY`, a strict `Referrer-Policy`, a restrictive
`Permissions-Policy`, and a CSP with `frame-ancestors 'none'`,
`object-src 'none'`, `base-uri 'self'` and `form-action 'self'`. `connect-src`
is pinned to the configured Supabase project rather than a wildcard.
`script-src` keeps `'unsafe-inline'` because Next injects its own bootstrap
inline — a nonce-based policy would mean moving that, which is a larger change
than the threat warrants.

Report and admin routes additionally send `X-Robots-Tag: noindex, nofollow`
and `Cache-Control: private, no-store`. `/robots.txt` disallows `/r/`,
`/admin` and `/api/`; the sitemap lists only the two public pages.

### Scheduled follow-ups

`vercel.json` schedules `/api/cron/follow-ups` daily. Add `CRON_SECRET` to the
Vercel environment — Vercel Cron sends it as `Authorization: Bearer …`.
Without the secret the endpoint rejects every request, so automation stays off
until you deliberately turn it on.

---

## Payments

Ships with a `manual` provider: the CTA opens whatever checkout URL you set —
a Lemon Squeezy link, a Stripe Payment Link, a Tap or Moyasar link, anything
that supports Mada and Apple Pay. That is genuinely all a launch needs, and it
avoids committing to a provider before the first customer.

The flow: the candidate picks a package → `/api/checkout` creates a pending
order and records `checkout_started` → they are sent to the hosted checkout
with `?ref=<order reference>` → the webhook (or the admin's **Mark paid**
button) settles the order and advances the lead to `paid`.

Marking an order paid by hand records the provider as `manual`, so the record
shows plainly that a person asserted it rather than a verified webhook.

To integrate a provider properly, add an adapter implementing
`PaymentProvider` in `src/lib/payments/index.ts` and register it. Nothing
outside that directory needs to change — the CTA and the webhook both talk to
the interface.

The webhook **fails closed**: with no `PAYMENT_WEBHOOK_SECRET` it rejects
everything, because an unverified webhook could grant paid access for free.
Writes are idempotent on `(provider, provider_reference)` since every provider
retries.

---

## What the owner must still do

Nothing in this list is code — it is all accounts and credentials only you can
create:

- [ ] Create the Supabase project and run all eight migrations
      (`pnpm check:db` tells you which are missing)
- [ ] Create the admin user in Supabase Auth matching `ADMIN_EMAIL`
- [ ] Create the Resend account and verify your sending domain's DNS
- [ ] **Set real prices** in `service_packages` — until you do, the report
      shows "price on request" instead of a figure and no checkout can start
- [ ] Set up a payment provider / checkout link and set
      `NEXT_PUBLIC_CV_SERVICE_CHECKOUT_URL`, plus `PAYMENT_WEBHOOK_SECRET` if
      the provider supports webhooks
- [ ] Add all environment variables in Vercel and deploy
- [ ] Point `NEXT_PUBLIC_APP_URL` at the real domain
- [ ] Set `CRON_SECRET` if you want follow-ups sent automatically
- [ ] Optionally set `OUTREACH_SENDER_NAME` so generated messages are signed
- [ ] Optionally set `CAREER_AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY`
      for a better-written preview at roughly $0.03–0.04 per lead. The funnel
      is fully functional without it.

---

## Project structure

```
src/
  app/
    page.tsx                 landing
    scan/                    self-service upload → animated scan → reveal
    r/[token]/               the candidate report (server-rendered by token)
    career/                  public entry point (/career) and the
                             personalised preview (/career/[token])
    admin/                   pipeline, leads command centre, server actions
    api/                     analyze, report, career, checkout, webhook, cron
  components/
    scan/                    uploader, scan experience, score reveal
    report/                  hero, headline findings, transformation,
                             positioning, recommendation, packages, detail
    career/                  the preview experience, public entry, tracking
    admin/                   login, pipeline, lead detail, career panel,
                             command centre, primitives
    layout/                  header, footer, language switcher
  lib/
    analysis/                the scoring engine — unchanged, deterministic
      config.ts              all weights and thresholds live here
      engine.ts              orchestration, potential score
      dimensions/            the nine scorers
      lexicon.ts             bilingual EN/AR vocabularies
      normalize.ts           raw text → structured CV
      rewrite.ts             deterministic, non-fabricating rewrites
    report/
      narrative.ts           score → the story the candidate reads
      overrides.ts           admin edits, applied at read time
    career/                  the LinkedIn-lead funnel
      profile.ts             the canonical CareerProfile and its provenance
      sources/               acquisition adapters + LinkedIn paste cleanup
      normalize.ts           source text → CareerProfile
      analysis.ts            the eight presence dimensions, strength vs
                             presentation
      intelligence.ts        the four sales statements, headline, before/after
      offer.ts               which package to recommend, and when not to
      outreach.ts            the message you copy and send
      quality.ts             the gate that blocks an unsupported claim
      conversion.ts          the internal lead score and funnel stage
      ai.ts                  the one optional model call, and its containment
      pipeline.ts            acquire → analyse → offer → preview → outreach
    crm/
      status.ts              the lead lifecycle and its ordering
      temperature.ts         the lead scoring model
      events.ts              the closed set of engagement events
      repository.ts          leads, orders, deliverables, events
    followups/               the nudge rules, and their dispatch
    packages/                service tiers, priced from the database
    admin/                   guard, pipeline queries, lead detail
    parsing/                 PDF / DOCX / TXT extraction
    i18n/                    bilingual copy and locale context
    payments/  ai/  email/   provider abstractions and templates
supabase/migrations/         schema, RLS, storage, pipeline, career previews
tests/fixtures/real-cvs/     real CVs for the inspection harness
scripts/inspect-cv.ts        the debugging harness
scripts/qa/career-funnel.ts  end-to-end funnel check (`pnpm qa:career`)
```

### Where the business logic lives

Not in components. `src/lib/report/narrative.ts`, `src/lib/crm/temperature.ts`,
`src/lib/crm/status.ts` and `src/lib/followups/engine.ts` are pure, take their
inputs explicitly, and are covered by tests. The React tree renders what they
return.

### Tuning the scoring

All weights and thresholds are in `src/lib/analysis/config.ts`. The nine
dimensions sum to 100 and a test asserts it. Adjusting a weight there changes
the score everywhere, with no magic numbers hidden in the scorers.

---

## Privacy

- Original uploads are parsed in memory and never written to disk in the
  default `temporary` retention mode. Only extracted text is persisted.
- CVs are never made publicly accessible. There is no public bucket.
- Report URLs are unguessable, `noindex`, and served `no-store`.
- The admin dashboard never reads CV text.

Career previews carry a stronger obligation, because they hold information
about someone who did not ask you for anything:

- Preview tokens come from the same 157-bit generator as report tokens.
- `/career` is public and indexable; every path beneath it is `noindex`,
  `nofollow`, `no-store`, disallowed in `robots.txt` and absent from the
  sitemap. A preview must never become an indexed shadow profile.
- The evidence corpus — the prospect's own source text — is stripped before
  anything reaches the browser. The page renders derived statements only.
- Pasted profile text is sanitised on ingest and never rendered as markup.
- The event beacon accepts a closed enum with a strict metadata schema and is
  rate limited per token. No fingerprinting, no dwell timers, no third-party
  scripts.
- Every preview can be revoked (the link dies, the record stays) or deleted
  outright, which cascades to its engagement data.
- A cold prospect is never emailed. Automatic follow-ups require an address
  they gave you themselves.

> **Note:** `tests/fixtures/real-cvs/` contains real CVs with real contact
> details. If this repository is ever made public, remove them first or move
> them behind `.gitignore`.
