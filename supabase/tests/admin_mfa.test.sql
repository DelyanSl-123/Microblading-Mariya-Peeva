-- pgTAP tests for the two-factor requirement: admin rights only with an aal2 session.
begin;
select plan(11);

insert into auth.users (id, email, raw_user_meta_data) values
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg', '{"full_name": "Боби"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

-- Signs in as uid with the given assurance level (null = claim missing).
create function pg_temp.login(uid uuid, aal text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_strip_nulls(json_build_object('sub', uid, 'role', 'authenticated', 'aal', aal))::text,
    true);
  set local role authenticated;
$$;

-- ---------------------------------------------------------------- admin, password only
select pg_temp.login('33333333-3333-3333-3333-333333333333', 'aal1');
select is(public.is_admin(), false, 'an admin signed in with the password only is not admin');
select throws_ok($$select public.admin_set_work_days(array[current_date + 3], true)$$,
  '42501', 'admin_only', 'admin functions refuse an aal1 session');
select is((select role::text from public.profiles where id = '33333333-3333-3333-3333-333333333333'),
  'admin', 'the admin can still read the own profile (to reach the code step)');
select is((select count(*)::int from public.profiles), 1,
  'an aal1 admin sees only the own profile, not everyone''s');
reset role;

-- ---------------------------------------------------------------- admin, no aal claim at all
select pg_temp.login('33333333-3333-3333-3333-333333333333', null);
select is(public.is_admin(), false, 'a token without an aal claim is not admin');
reset role;

-- ---------------------------------------------------------------- admin, forged-looking values
select pg_temp.login('33333333-3333-3333-3333-333333333333', 'AAL2');
select is(public.is_admin(), false, 'only the exact value aal2 counts');
reset role;

-- ---------------------------------------------------------------- admin with the second factor
select pg_temp.login('33333333-3333-3333-3333-333333333333', 'aal2');
select is(public.is_admin(), true, 'the admin with the code (aal2) is admin');
select lives_ok($$select public.admin_set_work_days(array[current_date + 3], true)$$,
  'admin functions work with aal2');
select is((select count(*)::int from public.profiles), 2, 'the aal2 admin reads all profiles');
reset role;

-- ---------------------------------------------------------------- a client with aal2
select pg_temp.login('22222222-2222-2222-2222-222222222222', 'aal2');
select is(public.is_admin(), false, 'a second factor does not make a client admin');
reset role;

-- ---------------------------------------------------------------- anon
set local role anon;
select throws_ok('select public.is_admin()', '42501', null, 'anon cannot call is_admin()');
reset role;

select * from finish();
rollback;
