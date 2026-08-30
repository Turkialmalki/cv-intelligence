-- ---------------------------------------------------------------------------
-- 0016 — the full-CV surface
--
-- The showroom used to show page one of the rebuilt CV and withhold the rest.
-- It now renders the whole document for free and sells the ability to take it
-- away, which splits one funnel step into three questions the old vocabulary
-- could not answer:
--
--   'full_cv_viewed'   — they reached and read the rebuilt CV.
--   'cv_copy_blocked'  — they tried to copy, cut, right-click or print it.
--   'cv_exported'      — a paid export was produced and handed over.
--
-- `cv_copy_blocked` is the interesting one commercially. Somebody selecting
-- their own rebuilt CV and pressing ⌘C has already decided they want the
-- document; the gap between that event and 'checkout_started' is the clearest
-- read on whether the unlock prompt is doing its job. It counts attempts and
-- records nothing about what was selected — a closed `via` enum and no more —
-- because instrumenting what a person highlights while reading their own CV
-- would be surveillance rather than analytics.
--
-- `cv_exported` is written server-side by the export route, after it has
-- checked settled orders. It is not in the client-reportable set, so the
-- browser beacon cannot claim a purchase happened.
--
-- Widening only: every previous event name is preserved, so existing rows stay
-- valid and open-rate remains answerable across the change.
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
      'checkout_started', 'payment_completed',
      -- Added in 0016.
      'full_cv_viewed', 'cv_copy_blocked', 'cv_exported'
    )
  );
