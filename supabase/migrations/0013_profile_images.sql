-- ---------------------------------------------------------------------------
-- 0013 — profile photographs
--
-- The showroom's strongest single element is the prospect's own face: someone
-- opening an unsolicited link and seeing themselves knows within a second
-- that a person looked at their profile. There is no legitimate automated
-- source for that image, so the operator supplies it — by upload, or by
-- pasting a URL a provider legitimately gave us.
--
-- This bucket is PUBLIC, unlike the CV bucket in 0003. That is deliberate and
-- it is the reason the bucket is separate: the image has to load in a
-- prospect's browser from a link we did not authenticate, and signed URLs
-- expire, which would silently blank the poster card on a preview sent last
-- week. Nothing but profile photographs goes in here.
--
-- Writes are service-role only. No policies are created for anon or
-- authenticated, so RLS on storage.objects denies them by default and the
-- only path to an object is through an admin-guarded server action.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-images',
  'profile-images',
  true,
  4194304,                       -- 4 MB. A portrait, not a photo library.
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public             = excluded.public,
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
