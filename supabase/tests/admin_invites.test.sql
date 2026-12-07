-- pgTAP tests for admin invites (public.invite_admin + sign-up trigger).
begin;
select plan(13);

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.admin_invites'::regclass),
  'RLS is enabled on admin_invites');
select table_privs_are('public', 'admin_invites', 'anon', array[]::text[], 'anon has no access');
select table_privs_are('public', 'admin_invites', 'authenticated', array[]::text[],
  'authenticated has no access');
select function_privs_are('public', 'invite_admin', array['text'], 'authenticated', array[]::text[],
  'invite_admin() is not callable through the API');

-- Invite before registration (mixed case and spaces are normalised).
select is(public.invite_admin('  Owner@Test.BG '), 'invited: owner@test.bg becomes admin on sign-up',
  'inviting an unregistered e-mail remembers it');
select is(public.invite_admin('owner@test.bg'), 'invited: owner@test.bg becomes admin on sign-up',
  'inviting twice is harmless');
insert into auth.users (id, email, raw_user_meta_data) values
  ('44444444-4444-4444-4444-444444444444', 'OWNER@test.bg', '{"full_name": "Мария", "role": "client"}'),
  ('55555555-5555-5555-5555-555555555555', 'client@test.bg', '{"role": "admin"}');
select is((select role::text from public.profiles where id = '44444444-4444-4444-4444-444444444444'),
  'admin', 'an invited e-mail is admin right after sign-up');
select is((select role::text from public.profiles where id = '55555555-5555-5555-5555-555555555555'),
  'client', 'everyone else is still a client, whatever the browser sends');

-- Invite after registration.
insert into auth.users (id, email) values ('66666666-6666-6666-6666-666666666666', 'late@test.bg');
select is(public.invite_admin('late@test.bg'), 'admin now: late@test.bg',
  'inviting a registered e-mail makes it admin immediately');
select is((select role::text from public.profiles where id = '66666666-6666-6666-6666-666666666666'),
  'admin', 'the registered profile is now admin');

select throws_ok($$select public.invite_admin('not-an-email')$$, '22023', null,
  'an invalid e-mail is rejected');

-- The API roles cannot read or add invites.
select pg_temp.login('55555555-5555-5555-5555-555555555555');
select throws_ok($$select * from public.admin_invites$$, '42501', null, 'a client cannot read invites');
select throws_ok($$insert into public.admin_invites (email) values ('me@test.bg')$$, '42501', null,
  'a client cannot invite herself');
reset role;

select * from finish();
rollback;
