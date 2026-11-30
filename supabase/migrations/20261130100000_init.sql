-- Initial groundwork for the Mariya Peeva PMU Studio Supabase project.
--
-- Conventions for every later migration (accounts, bookings, gallery):
--   * every table in `public` gets ROW LEVEL SECURITY enabled in the same migration that creates it;
--   * functions are not executable by the API roles unless granted explicitly (see below);
--   * the service_role key is never used in the browser.

-- New functions are NOT executable by anon/authenticated by default (PUBLIC can only be revoked
-- globally, anon/authenticated per schema).
-- Each function that should be callable through the API gets an explicit GRANT.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- Keep-alive probe used by .github/workflows/supabase-keepalive.yml.
-- A real database query once a day keeps the Free-plan project from being paused
-- after 7 days of inactivity. It reads no data and needs no table.
create or replace function public.keepalive()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.now();
$$;

comment on function public.keepalive() is
  'Health/keep-alive probe for the daily GitHub Actions ping. Returns the server time.';

revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
