-- pgTAP tests for gift vouchers: closed table, service_role-only payment functions, the public
-- voucher page by secret token and the admin list / redeem functions.
begin;
select plan(47);

-- ---------------------------------------------------------------- fixtures (as postgres)
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'ana@test.bg', '{"full_name": "Ана Иванова"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

-- ---------------------------------------------------------------- schema & privileges
select has_table('public', 'gift_vouchers', 'gift_vouchers table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.gift_vouchers'::regclass),
  'RLS is enabled on gift_vouchers');
select table_privs_are('public', 'gift_vouchers', 'anon', array[]::text[],
  'anon has no privileges on vouchers');
select table_privs_are('public', 'gift_vouchers', 'authenticated', array[]::text[],
  'authenticated has no privileges on vouchers');
select function_privs_are('public', 'voucher_create',
  array['text', 'integer', 'text', 'text', 'text', 'text'], 'anon', array[]::text[],
  'anon cannot create vouchers');
select function_privs_are('public', 'voucher_create',
  array['text', 'integer', 'text', 'text', 'text', 'text'], 'authenticated', array[]::text[],
  'a signed-in user cannot create vouchers directly');
select function_privs_are('public', 'voucher_mark_paid',
  array['uuid', 'text', 'integer', 'text', 'text'], 'anon', array[]::text[],
  'anon cannot mark a voucher paid');
select function_privs_are('public', 'voucher_mark_paid',
  array['uuid', 'text', 'integer', 'text', 'text'], 'authenticated', array[]::text[],
  'a signed-in user cannot mark a voucher paid');
select function_privs_are('public', 'voucher_cancel_pending', array['text'], 'anon',
  array[]::text[], 'anon cannot cancel vouchers');
select function_privs_are('public', 'voucher_public', array['uuid'], 'anon', array['EXECUTE'],
  'anon can open a voucher by its secret link');
select function_privs_are('public', 'admin_vouchers', array[]::text[], 'anon', array[]::text[],
  'anon cannot list vouchers');
select function_privs_are('public', 'admin_redeem_voucher', array['text', 'text'], 'anon',
  array[]::text[], 'anon cannot redeem vouchers');

-- ---------------------------------------------------------------- service_role: create
create temp table t (name text primary key, id uuid, token uuid) on commit drop;
grant all on t to public;
set local role service_role;

insert into t select 'a', id, view_token
  from public.voucher_create('MP-AAAA-BBBB', 10000, ' Ана Иванова ', 'Ana@Test.bg ',
                             'Мама', 'Честит рожден ден!');
select is((select count(*)::int from t), 1, 'voucher_create returns id and view token');
select is((select status::text from public.gift_vouchers where code = 'MP-AAAA-BBBB'), 'pending',
  'a new voucher is unpaid');
select is((select buyer_email from public.gift_vouchers where code = 'MP-AAAA-BBBB'),
  'ana@test.bg', 'buyer e-mail is trimmed and lower-cased');
select throws_ok(
  $$select public.voucher_create('MP-0000-BBBB', 10000, 'Ана', 'a@b.bg', 'X', '')$$,
  '23514', null, 'a code with ambiguous symbols (0) is rejected');
select throws_ok(
  $$select public.voucher_create('MP-CCCC-DDDD', 1900, 'Ана', 'a@b.bg', 'X', '')$$,
  '23514', null, 'amount below 20 € is rejected');
select throws_ok(
  $$select public.voucher_create('MP-CCCC-DDDD', 5050, 'Ана', 'a@b.bg', 'X', '')$$,
  '23514', null, 'amount must be whole euros');
select throws_ok(
  $$select public.voucher_create('MP-CCCC-DDDD', 50100, 'Ана', 'a@b.bg', 'X', '')$$,
  '23514', null, 'amount above 500 € is rejected');
select throws_ok(
  $$select public.voucher_create('MP-CCCC-DDDD', 5000, 'Ана', 'not-an-email', 'X', '')$$,
  '23514', null, 'invalid e-mail is rejected');
select throws_ok(
  $$select public.voucher_create('MP-AAAA-BBBB', 5000, 'Ана', 'z@b.bg', 'X', '')$$,
  '23505', null, 'codes are unique');
select throws_ok(
  $$select public.voucher_create('MP-CCCC-DDDD', 5000, 'Ана', 'z@b.bg', 'X', repeat('я', 301))$$,
  '23514', null, 'message longer than 300 characters is rejected');

-- rate limit: 5 started purchases per e-mail per hour (1 already exists)
select public.voucher_create('MP-EEEE-EEE' || n, 5000, 'Ана', 'ana@test.bg', 'X', '')
  from (values ('2'), ('3'), ('4'), ('5')) v(n);
select throws_ok(
  $$select public.voucher_create('MP-EEEE-EEE6', 5000, 'Ана', 'ANA@test.bg', 'X', '')$$,
  'P0001', 'too_many_requests', 'the 6th purchase from one e-mail within an hour is refused');

-- ---------------------------------------------------------------- visitor before payment
reset role;
set local role anon;
select is((select status::text from public.voucher_public((select token from t where name = 'a'))),
  'pending', 'visitor sees the unpaid status');
select is((select code from public.voucher_public((select token from t where name = 'a'))), null,
  'the code is hidden until the voucher is paid');
select is((select count(*)::int from public.voucher_public(gen_random_uuid())), 0,
  'an unknown link shows nothing');
select throws_ok($$select * from public.gift_vouchers$$, '42501', null,
  'anon cannot read the table');

-- ---------------------------------------------------------------- service_role: payment
reset role;
set local role service_role;
select public.voucher_attach_session((select id from t where name = 'a'), 'cs_test_a');
select throws_ok(
  $$select public.voucher_mark_paid((select id from t where name = 'a'), 'cs_test_a', 5000, 'eur', 'pi_1')$$,
  'P0001', 'amount_mismatch', 'a payment of a different amount does not mark the voucher paid');
select throws_ok(
  $$select public.voucher_mark_paid((select id from t where name = 'a'), 'cs_other', 10000, 'eur', 'pi_1')$$,
  'P0001', 'session_mismatch', 'a payment from another checkout session is refused');
select ok(public.voucher_mark_paid((select id from t where name = 'a'), 'cs_test_a', 10000, 'EUR', 'pi_1'),
  'the matching payment marks the voucher paid');
select ok(public.voucher_mark_paid((select id from t where name = 'a'), 'cs_test_a', 10000, 'eur', 'pi_1'),
  'a repeated webhook is harmless (idempotent)');
select ok((select expires_at between now() + interval '364 days' and now() + interval '366 days'
             from public.gift_vouchers where code = 'MP-AAAA-BBBB'),
  'a paid voucher is valid for 12 months');
select public.voucher_cancel_pending('cs_test_a');
select is((select status::text from public.gift_vouchers where code = 'MP-AAAA-BBBB'), 'paid',
  'an expired-session event does not cancel a paid voucher');

reset role;
set local role anon;
select is((select code from public.voucher_public((select token from t where name = 'a'))),
  'MP-AAAA-BBBB', 'the code is shown once the voucher is paid');
select is((select buyer_name from public.voucher_public((select token from t where name = 'a'))),
  'Ана', 'only the buyer''s first name is shown on the voucher');

-- ---------------------------------------------------------------- client is not admin
reset role;
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select throws_ok($$select * from public.admin_vouchers()$$, '42501', 'admin_only',
  'a client cannot list vouchers');
select throws_ok($$select public.admin_redeem_voucher('MP-AAAA-BBBB')$$, '42501', 'admin_only',
  'a client cannot redeem a voucher');
select throws_ok($$select * from public.gift_vouchers$$, '42501', null,
  'a client cannot read the table');

-- ---------------------------------------------------------------- admin
reset role;
-- an expired paid voucher
insert into public.gift_vouchers (code, amount_cents, buyer_name, buyer_email, recipient_name,
                                  status, paid_at, expires_at)
values ('MP-XPRD-XPRD', 5000, 'Боби', 'b@test.bg', 'Ина', 'paid', now() - interval '13 months',
        now() - interval '1 month');
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is((select count(*)::int from public.admin_vouchers()), 2,
  'admin sees only paid vouchers (unpaid checkouts are hidden)');
select is((select buyer_email from public.admin_vouchers() where code = 'MP-AAAA-BBBB'),
  'ana@test.bg', 'admin sees the buyer''s e-mail');
select is((public.admin_redeem_voucher(' mp-aaaa-bbbb ', 'Микроблейдинг')).status::text,
  'redeemed', 'admin redeems a voucher by its code (case and spaces ignored)');
select throws_ok($$select public.admin_redeem_voucher('MP-AAAA-BBBB')$$, 'P0001',
  'voucher_already_redeemed', 'a voucher cannot be used twice');
select throws_ok($$select public.admin_redeem_voucher('MP-XPRD-XPRD')$$, 'P0001',
  'voucher_expired', 'an expired voucher cannot be used');
select throws_ok($$select public.admin_redeem_voucher('MP-EEEE-EEE2')$$, 'P0002',
  'voucher_not_found', 'an unpaid voucher cannot be used');
select throws_ok($$select public.admin_redeem_voucher('MP-XXXX-XXXX')$$, 'P0002',
  'voucher_not_found', 'an unknown code is reported');
select throws_ok($$select public.admin_redeem_voucher('MP-XPRD-XPRD', repeat('a', 201))$$,
  '22023', 'invalid_input', 'the note is limited to 200 characters');

-- ---------------------------------------------------------------- housekeeping
reset role;
update public.gift_vouchers set created_at = now() - interval '8 days' where code = 'MP-EEEE-EEE2';
set local role service_role;
select public.voucher_create('MP-NEWW-NEWW', 5000, 'Ина', 'ina@test.bg', 'X', '');
reset role;
select is((select count(*)::int from public.gift_vouchers where code = 'MP-EEEE-EEE2'), 0,
  'abandoned unpaid vouchers older than 7 days are deleted');

select * from finish();
rollback;
