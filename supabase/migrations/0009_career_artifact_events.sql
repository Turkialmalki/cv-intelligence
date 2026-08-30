-- ---------------------------------------------------------------------------
-- 0009 — artifact engagement events
--
-- The rebuilt preview shows the prospect three generated artifacts (CV,
-- LinkedIn concept, personal site) and a career map. Knowing which of those a
-- lead actually looked at is the difference between "they opened it" and
-- "they read the CV twice and went straight to the offer", which is the
-- signal the follow-up decision is made on.
--
-- The vocabulary stays closed. `career_events` is reachable with nothing but
-- a preview token, so an open event_type column would be an unauthenticated
-- write of arbitrary strings into the database.
--
-- Existing rows are unaffected: this only widens the permitted set.
-- ---------------------------------------------------------------------------

alter table public.career_events
  drop constraint if exists career_events_type_check;

alter table public.career_events
  add constraint career_events_type_check check (
    event_type in (
      'lead_created', 'profile_resolved', 'analysis_completed',
      'preview_generated', 'preview_sent',
      'preview_opened', 'preview_returned',
      'headline_viewed', 'transformation_viewed', 'portfolio_preview_viewed',
      'offer_viewed', 'pricing_viewed',
      -- Added in 0009.
      'analysis_viewed', 'cv_preview_viewed', 'linkedin_preview_viewed',
      'cta_clicked',
      'checkout_started', 'payment_completed'
    )
  );
