-- pgTAP tests for the free consultation form: what visitors can send, limits, admin-only access
-- and deletion after 60 days.
begin;
select plan(54);

insert into auth.users (id, email, raw_user_meta_data) values
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg', '{"full_name": "Боби"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', aal)::text, true);
  set local role authenticated;
$$;
create function pg_temp.from_ip(ip text) returns void language sql as $$
  select set_config('request.headers', json_build_object('cf-connecting-ip', ip)::text, true);
$$;
-- A JPEG header followed by n zero bytes, in base64.
create function pg_temp.jpeg(n int default 200) returns text language sql immutable as $$
  select translate(encode('\xffd8ffe0'::bytea || decode(repeat('00', n), 'hex'), 'base64'), E'\n', '');
$$;
grant execute on function pg_temp.jpeg(int), pg_temp.from_ip(text) to anon, authenticated;

-- ---------------------------------------------------------------- schema & privileges
select has_table('public', 'consultations', 'consultations table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.consultations'::regclass),
  'RLS is enabled on consultations');
select table_privs_are('public', 'consultations', 'anon', array[]::text[], 'anon has no table access');
select table_privs_are('public', 'consultations', 'authenticated', array[]::text[],
  'authenticated has no table access');
select function_privs_are('public', 'send_consultation',
  array['text', 'text', 'text', 'text', 'text'], 'anon', array['EXECUTE'], 'anon can send a request');
select function_privs_are('public', 'admin_list_consultations', array[]::text[], 'anon',
  array[]::text[], 'anon cannot list requests');
select function_privs_are('public', 'admin_consultation_photo', array['bigint'], 'anon',
  array[]::text[], 'anon cannot read a photo');
select function_privs_are('public', 'admin_set_consultation_handled', array['bigint', 'boolean'],
  'anon', array[]::text[], 'anon cannot mark a request');
select function_privs_are('public', 'admin_mark_consultations_seen', array['bigint[]'], 'anon',
  array[]::text[], 'anon cannot mark requests as opened');
select function_privs_are('public', 'admin_delete_consultation', array['bigint'], 'anon',
  array[]::text[], 'anon cannot delete a request');
select function_privs_are('public', 'prune_consultations', array[]::text[], 'anon',
  array[]::text[], 'anon cannot call the clean-up directly');

-- ---------------------------------------------------------------- phone numbers
select is(public.normalize_phone('0888 123 456'), '+359888123456', 'a Bulgarian mobile number');
select is(public.normalize_phone('02/987-6543'), '+35929876543', 'a landline number');
select is(public.normalize_phone('00359 888 123 456'), '+359888123456', '00 becomes +');
select is(public.normalize_phone('+44 (7700) 900-123'), '+447700900123', 'a foreign number');
select is(public.normalize_phone('12345'), null, 'too short');
select is(public.normalize_phone('0888 12 34 56 78 90'), null, 'too long');
select is(public.normalize_phone('обади се'), null, 'not a number');
select is(public.normalize_phone(null), null, 'missing');

-- ---------------------------------------------------------------- a visitor sends
set local role anon;
select pg_temp.from_ip('203.0.113.1');
select lives_ok($$select public.send_consultation('0888 123 456', pg_temp.jpeg(), '  Искам пудрови вежди  ', 'PhiBrows')$$,
  'a phone number and a photo are accepted');
select lives_ok($$select public.send_consultation('0888 000 001', pg_temp.jpeg())$$,
  'message and procedure are optional');
select lives_ok($$select public.send_consultation('0888 000 002', pg_temp.jpeg(), '', '', 'http://spam')$$,
  'a bot that fills the hidden field gets a normal answer');
select throws_ok($$select public.send_consultation('123', pg_temp.jpeg())$$,
  '22023', 'invalid_phone', 'a bad phone number is rejected');
select throws_ok($$select public.send_consultation('0888123456', null)$$,
  '22023', 'invalid_photo', 'a missing photo is rejected');
select throws_ok($$select public.send_consultation('0888123456', 'не е base64!')$$,
  '22023', 'invalid_photo', 'a broken photo is rejected');
select throws_ok($$select public.send_consultation('0888123456', encode(convert_to(repeat('<svg/>', 50), 'UTF8'), 'base64'))$$,
  '22023', 'invalid_photo', 'a file that is not a JPEG is rejected');
select throws_ok($$select public.send_consultation('0888123456', pg_temp.jpeg(511997))$$,
  '22023', 'invalid_photo', 'a photo one byte over 500 KB is rejected');
select throws_ok($$select public.send_consultation('0888123456', pg_temp.jpeg(), repeat('я', 501))$$,
  '22023', 'invalid_message', 'a message over 500 characters is rejected');
select throws_ok($$select * from public.consultations$$, '42501', null,
  'a visitor cannot read the requests');
reset role;
select is((select count(*)::int from public.consultations), 2, 'the bot request was not saved');
select results_eq(
  $$select phone, message, procedure_name from public.consultations order by id limit 1$$,
  $$values ('+359888123456', 'Искам пудрови вежди', 'PhiBrows')$$,
  'phone, message and procedure are saved clean');

set local role anon;
select pg_temp.from_ip('203.0.113.9');
select lives_ok($$select public.send_consultation('0888 000 003', pg_temp.jpeg(511996))$$,
  'a photo of exactly 500 KB is accepted');
reset role;
select is((select octet_length(photo) from public.consultations where phone = '+359888000003'),
  512000, 'and saved whole');
delete from public.consultations where phone = '+359888000003';
-- sent before the limit became 500 KB
insert into public.consultations (phone, photo)
values ('+359888000004', decode(pg_temp.jpeg(1000000), 'base64'));
select lives_ok($$update public.consultations set handled_at = now() where phone = '+359888000004'$$,
  'an older, larger photo can still be marked as answered');
delete from public.consultations where phone = '+359888000004';
select pg_temp.from_ip('203.0.113.1');

-- ---------------------------------------------------------------- limits
set local role anon;
select public.send_consultation('088800001' || g, pg_temp.jpeg()) from generate_series(1, 3) g;
select throws_ok($$select public.send_consultation('0888000099', pg_temp.jpeg())$$,
  'P0001', 'too_many_requests', 'the sixth request in an hour from one address is refused');
select pg_temp.from_ip('203.0.113.2');
select public.send_consultation('0888 123 456', pg_temp.jpeg()) from generate_series(1, 2) g;
select throws_ok($$select public.send_consultation('+359888123456', pg_temp.jpeg())$$,
  'P0001', 'too_many_requests', 'the fourth request in a day for one number is refused');
reset role;
insert into public.consultations (phone, photo)
select '+35988800' || (1000 + g), decode(pg_temp.jpeg(), 'base64') from generate_series(1, 33) g;
set local role anon;
select throws_ok($$select public.send_consultation('0888000098', pg_temp.jpeg())$$,
  'P0001', 'consultations_full', 'more than 40 requests a day are refused');
reset role;
delete from public.consultations where phone like '+359888001%' or phone like '+35988800____';

-- ---------------------------------------------------------------- admin
create temp table ids as select min(id) as first from public.consultations;
grant select on ids to authenticated;

select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok($$select public.admin_list_consultations()$$, '42501', 'admin_only',
  'another account cannot list requests');
select throws_ok($$select public.admin_consultation_photo((select first from ids))$$, '42501',
  'admin_only', 'another account cannot open a photo');
select throws_ok($$select public.admin_mark_consultations_seen(array[1])$$, '42501',
  'admin_only', 'another account cannot mark requests as opened');
select throws_ok($$select public.admin_delete_consultation((select first from ids))$$, '42501',
  'admin_only', 'another account cannot delete a request');
reset role;
select pg_temp.login('33333333-3333-3333-3333-333333333333', 'aal1');
select throws_ok($$select public.admin_list_consultations()$$, '42501', 'admin_only',
  'the admin without the second factor cannot list requests');
reset role;

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(public.admin_consultation_photo((select first from ids)), pg_temp.jpeg(),
  'the admin gets the photo back byte for byte');
select ok(not exists (select 1 from jsonb_array_elements(public.admin_list_consultations()) x
                      where x ->> 'seen' <> 'false'), 'a new request is unread');
select lives_ok($$select public.admin_mark_consultations_seen(array[(select first from ids)])$$,
  'the admin opens a request');
select is(array(select (x ->> 'id')::bigint from jsonb_array_elements(public.admin_list_consultations()) x
                where x ->> 'seen' = 'true'), array[(select first from ids)],
  'only the opened request is read');
select lives_ok($$select public.admin_set_consultation_handled((select first from ids), true)$$,
  'the admin marks a request as answered');
select is((select x ->> 'handled' from jsonb_array_elements(public.admin_list_consultations())
           with ordinality t(x, n) order by n desc limit 1), 'true',
  'answered requests go to the end of the list');
select ok(not (public.admin_list_consultations() -> 0) ?| array['photo', 'senderHash'],
  'the list has no photos and no sender hashes');
select lives_ok($$select public.admin_delete_consultation((select first from ids))$$,
  'the admin deletes a request');
select throws_ok($$select public.admin_consultation_photo((select first from ids))$$, 'P0002',
  'not_found', 'a deleted photo is gone');
reset role;

-- ---------------------------------------------------------------- deletion after 60 days
insert into public.consultations (phone, photo, created_at, sender_hash) values
  ('+359888777001', decode(pg_temp.jpeg(), 'base64'), now() - interval '61 days', null),
  ('+359888777002', decode(pg_temp.jpeg(), 'base64'), now() - interval '59 days', 'old');
set local role anon;
select ok(public.keepalive() is not null, 'the daily ping works for anon');
reset role;
select is(array(select phone from public.consultations where phone like '+359888777%'),
  array['+359888777002'], 'the ping deletes requests older than 60 days and keeps newer ones');
select is((select sender_hash from public.consultations where phone = '+359888777002'), null,
  'the sender hash is cleared after a day');

select * from finish();
rollback;
