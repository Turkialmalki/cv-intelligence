-- ---------------------------------------------------------------------------
-- 0012 — the entry product
--
-- The showroom sells the rebuilt CV as a low-friction first purchase: the
-- prospect can already see page one of their own document, and the rest of it
-- is one click away. Everything above that — LinkedIn, the personal page, the
-- full presence — becomes an upsell to somebody who has already bought once.
--
-- Pricing stays database-owned. The UI reads this row; it does not know a
-- number, and a package whose price is 0 renders as "price on request" rather
-- than as a fabricated figure.
--
-- The seed carries 10 USD because that is the entry price the owner
-- specified. `on conflict` deliberately does NOT touch `price` or `currency`,
-- following 0005: once the owner has set a real figure — or switched the
-- product to SAR — re-running migrations must never overwrite it.
-- ---------------------------------------------------------------------------

insert into public.service_packages
  (id, name, name_ar, tagline, tagline_ar, price, currency,
   features, features_ar, cta_label, cta_label_ar,
   is_recommended, is_upsell, sort_order)
values
  (
    'cv_unlock',
    'Career CV Unlock',
    'فتح السيرة الذاتية',
    'The full rebuild of the CV you can already see.',
    'إعادة البناء الكاملة للسيرة التي تراها أمامك.',
    10, 'USD',
    '["Complete optimised CV","ATS-ready structure","Every role rewritten, not just the first","Professional summary","Skills optimisation","Delivered as an editable document and a PDF"]'::jsonb,
    '["السيرة الذاتية كاملة ومحسّنة","هيكلة متوافقة مع أنظمة التوظيف","إعادة صياغة كل الأدوار لا الأول فقط","الملخص المهني","تحسين قسم المهارات","تُسلَّم كملف قابل للتعديل ونسخة PDF"]'::jsonb,
    'Unlock My Full CV', 'افتح سيرتي كاملة',
    false, false, 0
  )
on conflict (id) do update set
  name        = excluded.name,
  name_ar     = excluded.name_ar,
  tagline     = excluded.tagline,
  tagline_ar  = excluded.tagline_ar,
  features    = excluded.features,
  features_ar = excluded.features_ar,
  sort_order  = excluded.sort_order,
  updated_at  = now();
