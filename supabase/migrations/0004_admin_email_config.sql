-- ---------------------------------------------------------------------------
-- Admin email binding without a custom GUC.
--
-- 0002 expected the admin address in a database setting:
--     alter database postgres set app.admin_email = '...';
--
-- Hosted Supabase denies that: the `postgres` role is not a superuser, so both
-- ALTER DATABASE ... SET and ALTER ROLE ... SET fail with
--     ERROR: permission denied to set parameter "app.admin_email"
-- The result is that current_setting('app.admin_email', true) is always NULL
-- and is_admin() silently returns false for everyone, making the five admin
-- policies in 0002 dead code.
--
-- This migration stores the address in a locked-down table instead.
-- is_admin() is SECURITY DEFINER, so it can read the table while anon and
-- authenticated cannot. Behaviour is unchanged for every other role, and the
-- function still fails closed when no JWT email is present.
-- ---------------------------------------------------------------------------

create table if not exists public.app_config (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);

alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

insert into public.app_config (key, value)
values ('admin_email', 'turkialmalki202200@gmail.com')
on conflict (key) do update
  set value = excluded.value, updated_at = now();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select exists (
    select 1
    from public.app_config c
    where c.key = 'admin_email'
      and nullif(lower(coalesce(auth.jwt() ->> 'email', '')), '') = lower(c.value)
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
