-- ---------------------------------------------------------------------------
-- 0015 — one currency on the pricing surface
--
-- 0012 seeded `cv_unlock` at 10 USD while every other package on the same page
-- is priced in SAR. Two currencies on one pricing surface does not read as a
-- deliberate choice; it reads as a bug, and it costs trust on a page whose
-- entire pitch is that we looked carefully at this specific person.
--
-- ## The figure
--
-- 99 SAR. It is the entry product — the lowest-commitment thing on the page,
-- bought by somebody who has just watched their own CV get rebuilt in front of
-- them — so it sits at the bottom of the ladder rather than beside the tiers.
--
-- If the live catalogue's cheapest tier is also 99, this ties rather than
-- undercuts it, and the entry price should drop to 79 to stay visibly the
-- smallest number on the page. That is a one-line change here and needs no
-- code, which is the point of pricing living in the database.
--
-- ## Why this migration exists at all
--
-- 0012's `on conflict` deliberately does not touch `price` or `currency`, so
-- re-running it cannot repair this. Changing the currency of a live product is
-- exactly the kind of thing that should be an explicit, reviewable migration
-- rather than a silent side effect of replaying an old one.
--
-- Settled orders are not rewritten. An order records the amount and currency
-- charged at the time it was placed, and a historical USD sale stays a USD
-- sale — repricing the catalogue must never restate what somebody was
-- actually billed.
-- ---------------------------------------------------------------------------

update public.service_packages
   set price      = 99,
       currency   = 'SAR',
       updated_at = now()
 where id = 'cv_unlock';
