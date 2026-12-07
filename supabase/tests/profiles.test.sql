-- pgTAP tests for accounts: profiles table, RLS, role protection and set_user_role().
begin;
select plan(34);

-- ---------------------------------------------------------------- fixtures (as postgres)
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'ana@test.bg',
     '{"full_name": "  Ана   Иванова ", "phone": "0888 123 456"}'),
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg',
     '{"full_name": "Боби", "phone": "<script>", "role": "admin"}'),
  ('33333333-3333-3333-3333-333333333333', 'Maria@Test.bg', '{}');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

-- ---------------------------------------------------------------- schema
select has_table('public', 'profiles', 'profiles table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass),
  'RLS is enabled on profiles');
select col_is_pk('public', 'profiles', 'id', 'id is the primary key');
select fk_ok('public', 'profiles', 'id', 'auth', 'users', 'id', 'id references auth.users');
select col_default_is('public', 'profiles', 'role', 'client'::public.user_role,
  'new profiles default to client');

-- ---------------------------------------------------------------- sign-up trigger
select is((select count(*)::int from public.profiles), 3, 'a profile is created for every new user');
select is((select full_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'Ана Иванова', 'name from sign-up metadata is trimmed and whitespace collapsed');
select is((select phone from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  '0888 123 456', 'valid phone is stored');
select is((select phone from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  null, 'invalid phone from metadata is dropped');
select is((select role::text from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  'client', 'a forged "role": "admin" in sign-up metadata is ignored');
select is((select full_name from public.profiles where id = '33333333-3333-3333-3333-333333333333'),
  '', 'missing metadata gives an empty name');

-- ---------------------------------------------------------------- privileges
select table_privs_are('public', 'profiles', 'anon', array[]::text[], 'anon has no table privileges');
select table_privs_are('public', 'profiles', 'authenticated', array['SELECT'],
  'authenticated may only SELECT the whole table (UPDATE is column-level)');
select column_privs_are('public', 'profiles', 'role', 'authenticated', array['SELECT'],
  'authenticated cannot UPDATE the role column');
select column_privs_are('public', 'profiles', 'full_name', 'authenticated', array['SELECT', 'UPDATE'],
  'authenticated can UPDATE full_name');
select function_privs_are('public', 'set_user_role', array['text', 'user_role'], 'authenticated',
  array[]::text[], 'set_user_role() is not callable through the API');
select function_privs_are('public', 'set_user_role', array['text', 'user_role'], 'anon',
  array[]::text[], 'set_user_role() is not callable by anon');

-- ---------------------------------------------------------------- anon
set local role anon;
select throws_ok('select * from public.profiles', '42501', null, 'anon cannot read profiles');
reset role;

-- ---------------------------------------------------------------- client Ана
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select results_eq('select id::text from public.profiles',
  array['11111111-1111-1111-1111-111111111111'], 'a client sees only her own profile');
select is(public.is_admin(), false, 'is_admin() is false for a client');

update public.profiles set full_name = 'Ана Петрова', phone = '+359 888 111 222'
  where id = '11111111-1111-1111-1111-111111111111';
select is((select full_name from public.profiles), 'Ана Петрова', 'a client can edit her own name');

update public.profiles set full_name = 'hacked' where id = '22222222-2222-2222-2222-222222222222';
reset role;
select is((select full_name from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  'Боби', 'a client cannot edit someone else''s profile (no rows touched)');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
select throws_ok($$update public.profiles set role = 'admin'
                   where id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'a client cannot make herself admin');
select throws_ok($$insert into public.profiles (id) values ('44444444-4444-4444-4444-444444444444')$$,
  '42501', null, 'a client cannot insert profiles');
select throws_ok($$delete from public.profiles$$, '42501', null, 'a client cannot delete profiles');
select throws_ok($$update public.profiles set phone = 'abc'
                   where id = '11111111-1111-1111-1111-111111111111'$$,
  '23514', null, 'an invalid phone is rejected by the database');
select throws_ok($$update public.profiles set full_name = repeat('я', 81)
                   where id = '11111111-1111-1111-1111-111111111111'$$,
  '23514', null, 'a name over 80 characters is rejected');
select throws_ok($$select public.set_user_role('ana@test.bg', 'admin')$$,
  '42501', null, 'a client cannot call set_user_role()');
reset role;

-- ---------------------------------------------------------------- appointing the admin
select is((public.set_user_role('  maria@test.BG ', 'admin')).role::text, 'admin',
  'set_user_role() finds the user by e-mail case-insensitively');
select throws_ok($$select public.set_user_role('nobody@test.bg', 'admin')$$,
  'P0002', null, 'set_user_role() fails for an unknown e-mail');

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(public.is_admin(), true, 'is_admin() is true for the admin');
select is((select count(*)::int from public.profiles), 3, 'the admin sees every profile');
select throws_ok($$update public.profiles set role = 'client'
                   where id = '33333333-3333-3333-3333-333333333333'$$,
  '42501', null, 'even the admin cannot change roles through the API');
reset role;

-- ---------------------------------------------------------------- account deletion
delete from auth.users where id = '22222222-2222-2222-2222-222222222222';
select is((select count(*)::int from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  0, 'deleting the auth user deletes the profile');

select * from finish();
rollback;
