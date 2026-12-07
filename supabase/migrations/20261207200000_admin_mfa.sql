-- Two-factor sign-in (TOTP, e.g. Google Authenticator) is required for the admin.
--
-- Supabase Auth puts the assurance level of a session in the JWT claim "aal":
--   aal1 = signed in with the password only, aal2 = password + a code from the authenticator app.
-- From now on public.is_admin() is true only for an aal2 session. Everything the admin may do
-- (assert_admin() in every admin_* function, the site-photos Storage policies, reading all
-- profiles) goes through is_admin(), so a stolen password alone no longer changes the site.
--
-- The admin can still sign in with the password (aal1), read the own profile and enrol the
-- authenticator app: that is how the admin page reaches the code step.
-- Lost phone: remove the factor in the dashboard (Authentication → Users → the user → MFA
-- factors) or with  delete from auth.mfa_factors where user_id = '<id>';  then sign in and
-- enrol the new phone. See docs/supabase.md.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'admin'
    );
$$;

comment on function public.is_admin() is
  'True when the signed-in user has the admin role and signed in with the second factor (aal2).';
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
