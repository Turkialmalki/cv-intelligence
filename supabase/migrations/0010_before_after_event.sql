-- ---------------------------------------------------------------------------
-- 0010 — before/after engagement event
--
-- The Bento layout shows the transformation as its own tile, and whether a
-- lead actually opened it is the clearest read on whether the rewriting is
-- what sells them. Widening only; existing rows are unaffected.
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
      'analysis_viewed', 'cv_preview_viewed', 'linkedin_preview_viewed',
      'cta_clicked',
      -- Added in 0010.
      'before_after_viewed',
      'checkout_started', 'payment_completed'
    )
  );
