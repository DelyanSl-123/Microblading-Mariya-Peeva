-- pgTAP tests for phone-only booking: work days, removed booking API, invite-only accounts.
begin;
select plan(34);

insert into auth.users (id, email, raw_user_meta_data) values
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg', '{"full_name": "Боби"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

-- Studio-local today + n.
create function pg_temp.day(n int) returns date language sql stable as $$
  select (now() at time zone 'Europe/Sofia')::date + n;
$$;
grant execute on function pg_temp.day(int) to anon, authenticated;

-- ---------------------------------------------------------------- schema & privileges
select has_table('public', 'work_days', 'work_days table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.work_days'::regclass),
  'RLS is enabled on work_days');
select table_privs_are('public', 'work_days', 'anon', array[]::text[], 'anon has no table access');
select table_privs_are('public', 'work_days', 'authenticated', array[]::text[],
  'authenticated has no table access (writes go through admin_set_work_days)');
select function_privs_are('public', 'list_work_days', array['date', 'date'], 'anon',
  array['EXECUTE'], 'anon can read the public calendar');
select function_privs_are('public', 'admin_set_work_days', array['date[]', 'boolean'], 'anon',
  array[]::text[], 'anon cannot change work days');
select function_privs_are('public', 'signup_allowed', array['text', 'name'], 'authenticated',
  array[]::text[], 'signup_allowed() is not callable through the API');

-- ---------------------------------------------------------------- online booking is gone
select hasnt_function('public', 'free_slots', 'free_slots() was removed');
select hasnt_function('public', 'book_slot', 'book_slot() was removed');
select hasnt_function('public', 'my_bookings', 'my_bookings() was removed');
select hasnt_function('public', 'cancel_my_booking', 'cancel_my_booking() was removed');
select hasnt_function('public', 'admin_schedule', 'admin_schedule() was removed');
select hasnt_function('public', 'admin_procedures', 'admin_procedures() was removed');
select table_privs_are('public', 'bookings', 'authenticated', array[]::text[],
  'old bookings are not reachable through the API');
select table_privs_are('public', 'availability_slots', 'authenticated', array[]::text[],
  'old slots are not reachable through the API');
select table_privs_are('public', 'client_preferences', 'authenticated', array[]::text[],
  'client preferences are not reachable through the API');

-- ---------------------------------------------------------------- admin marks days
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(public.admin_set_work_days(array[pg_temp.day(1), pg_temp.day(2), pg_temp.day(2)], true),
  2, 'admin marks two days (duplicates merged)');
select is(public.admin_set_work_days(array[pg_temp.day(2), pg_temp.day(5)], true), 1,
  'an already marked day is skipped');
select is(public.admin_set_work_days(array[pg_temp.day(0)], true), 1, 'today can be marked');
select is(public.admin_set_work_days(array[pg_temp.day(5)], false), 1, 'admin clears a day');
select is(public.admin_set_work_days(array[pg_temp.day(9)], false), 0,
  'clearing a day that is not marked changes nothing');
select throws_ok($$select public.admin_set_work_days(array[pg_temp.day(-1)], true)$$,
  '22023', 'date_out_of_range', 'a past day is rejected');
select throws_ok($$select public.admin_set_work_days(array[pg_temp.day(366)], true)$$,
  '22023', 'date_out_of_range', 'more than a year ahead is rejected');
select throws_ok($$select public.admin_set_work_days(array[]::date[], true)$$,
  '22023', 'invalid_input', 'an empty list is rejected');
select throws_ok(
  $$select public.admin_set_work_days(array(select pg_temp.day(g) from generate_series(1, 63) g), true)$$,
  '22023', 'invalid_input', 'more than 62 days at once is rejected');
select throws_ok($$select public.admin_set_work_days(array[pg_temp.day(3)], null)$$,
  '22023', 'invalid_input', 'a missing on/off flag is rejected');
reset role;

-- ---------------------------------------------------------------- others cannot
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok($$select public.admin_set_work_days(array[pg_temp.day(3)], true)$$,
  '42501', 'admin_only', 'a non-admin account cannot mark days');
select throws_ok($$select * from public.work_days$$, '42501', null,
  'a non-admin account cannot read the table directly');
reset role;

-- ---------------------------------------------------------------- public calendar
set local role anon;
select is(array(select public.list_work_days()), array[pg_temp.day(0), pg_temp.day(1), pg_temp.day(2)],
  'anon sees the marked days in order');
select is(array(select public.list_work_days(pg_temp.day(1), pg_temp.day(1))), array[pg_temp.day(1)],
  'the range filter works');
reset role;
insert into public.work_days (day) values (pg_temp.day(-3)), (pg_temp.day(200));
set local role anon;
select is((select count(*)::int from public.list_work_days()), 3,
  'past days and days beyond 180 days are not shown');
reset role;

-- ---------------------------------------------------------------- invite-only accounts
select is(public.signup_allowed('new@test.bg', 'supabase_auth_admin'), false,
  'Supabase Auth cannot create an account for an e-mail that was not invited');
select public.invite_admin('Owner@Test.bg');
select is(public.signup_allowed(' owner@test.bg ', 'supabase_auth_admin'), true,
  'an invited e-mail can get an account');
select is(public.signup_allowed('new@test.bg', 'postgres'), true,
  'rows written in the SQL editor are not blocked');

select * from finish();
rollback;
