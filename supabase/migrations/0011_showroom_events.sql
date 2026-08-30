-- ---------------------------------------------------------------------------
-- 0011 — showroom conversion events
--
-- The preview became a showroom with a purchasable artifact on it, so the
-- funnel now has steps the old vocabulary could not express: whether the CV
-- card was actually reached, whether the unlock was clicked, and whether the
-- reader got as far as the complete-presence close.
--
-- `preview_opened` is deliberately reused as the "showroom opened" event
-- rather than renamed. Renaming it would orphan every row already written
-- and make open-rate unanswerable across the change.
--
-- Widening only: existing rows are unaffected.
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
      'before_after_viewed',
      -- Added in 0011.
      'cv_card_viewed', 'cv_unlock_clicked',
      'linkedin_offer_clicked', 'portfolio_offer_clicked',
      'complete_presence_viewed', 'complete_presence_clicked',
      'checkout_started', 'payment_completed'
    )
  );
