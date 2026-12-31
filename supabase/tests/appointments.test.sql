-- pgTAP tests for booking by the hour: open hours, what visitors can send, limits, the admin's
-- decisions, deletion after 30 days, the Google link and the history of the working hours.
begin;
select no_plan();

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
create function pg_temp.day(n int) returns date language sql stable as $$
  select (now() at time zone 'Europe/Sofia')::date + n;
$$;
create function pg_temp.book(n int, h int, phone text default '0888 123 456') returns void language sql as $$
  select public.book_appointment(pg_temp.day(n), h, 'Ана Иванова', phone, 'ana@test.bg');
$$;
grant execute on function pg_temp.day(int), pg_temp.from_ip(text), pg_temp.book(int, int, text)
  to anon, authenticated;

-- ---------------------------------------------------------------- privileges
select ok((select bool_and(relrowsecurity) from pg_class
           where oid in ('public.work_hours'::regclass, 'public.appointments'::regclass,
                         'public.google_link'::regclass)), 'RLS is enabled on the new tables');
select table_privs_are('public', t, r, array[]::text[], r || ' has no access to ' || t)
from unnest(array['work_hours', 'appointments', 'google_link']) t,
     unnest(array['anon', 'authenticated']) r;
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}') from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
     and p.proname ~ 'appointment|hour|google'),
  array['book_appointment', 'list_open_hours'], 'visitors can only read free hours and book');

-- ---------------------------------------------------------------- the admin opens hours
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select lives_ok($$select public.admin_set_work_hours(array[pg_temp.day(1), pg_temp.day(2)], array[12, 10, 18, 10])$$,
  'the admin opens hours on two days');
select throws_ok($$select public.admin_set_work_hours(array[pg_temp.day(1)], array[9])$$,
  '22023', 'invalid_input', 'before 10:00 is rejected');
select throws_ok($$select public.admin_set_work_hours(array[pg_temp.day(1)], array[19])$$,
  '22023', 'invalid_input', 'after 18:00 is rejected');
select throws_ok($$select public.admin_set_work_hours(array[]::date[], array[10])$$,
  '22023', 'invalid_input', 'no days is rejected');
select throws_ok($$select public.admin_set_work_hours(array[pg_temp.day(1)], null)$$,
  '22023', 'invalid_input', 'missing hours are rejected');
select throws_ok($$select public.admin_set_work_hours(array[pg_temp.day(-1)], array[10])$$,
  '22023', 'date_out_of_range', 'a past day is rejected');
reset role;
insert into public.work_days (day) values (pg_temp.day(3));
insert into public.procedures (category, name, slug, position) values ('brows', 'Тест процедура', 'test-protsedura', 999);

set local role anon;
select is(public.list_open_hours(), jsonb_build_array(
    jsonb_build_object('day', pg_temp.day(1), 'hours', '[10, 12, 18]'::jsonb),
    jsonb_build_object('day', pg_temp.day(2), 'hours', '[10, 12, 18]'::jsonb),
    jsonb_build_object('day', pg_temp.day(3), 'hours', '[]'::jsonb)),
  'visitors see the free hours in order; a day without hours has none');

-- ---------------------------------------------------------------- a visitor books
select pg_temp.from_ip('203.0.113.1');
select throws_ok($$select public.book_appointment(pg_temp.day(1), 10, 'Ана', '0888123456', 'ana@test.bg')$$,
  '22023', 'invalid_name', 'first and family name are needed');
select throws_ok($$select public.book_appointment(pg_temp.day(1), 10, 'Ана ' || repeat('я', 100), '0888123456', 'ana@test.bg')$$,
  '22023', 'invalid_name', 'a too long name is rejected');
select throws_ok($$select public.book_appointment(pg_temp.day(1), 10, 'Ана Иванова', '123', 'ana@test.bg')$$,
  '22023', 'invalid_phone', 'a bad phone is rejected');
select throws_ok(format($$select public.book_appointment(pg_temp.day(1), 10, 'Ана Иванова', '0888123456', %L)$$, e),
  '22023', 'invalid_email', 'bad e-mail: ' || coalesce(e, 'null'))
from unnest(array[null, '', 'ana', 'ana@test', 'ana@test.bg, b@test.bg', E'ana@test.bg\nBcc: x@y.bg', '<ana@test.bg>']) e;
select throws_ok($$select public.book_appointment(pg_temp.day(1), 10, 'Ана Иванова', '0888123456', 'ana@test.bg', '', 'Купи от http://spam')$$,
  '22023', 'invalid_procedure', 'a procedure that is not on the site is rejected');
select throws_ok($$select pg_temp.book(1, 11)$$, 'P0001', 'hour_taken', 'an hour that is not open');
select throws_ok($$select pg_temp.book(0, 0)$$, 'P0001', 'hour_taken', 'an hour in the past');
select lives_ok($$select public.book_appointment(pg_temp.day(1), 10, 'Бот Ботов', '0888123456', 'bot@test.bg', 'http://spam')$$,
  'a bot that fills the hidden field gets a normal answer');
select lives_ok($$select public.book_appointment(pg_temp.day(1), 10, '  Ана   Иванова ', '0888 123 456', ' Ana@Test.bg ')$$,
  'a free hour can be booked');
select throws_ok($$select pg_temp.book(1, 10, '0888 999 999')$$, 'P0001', 'hour_taken',
  'the hour is taken while it waits for the admin');
select is(public.list_open_hours() -> 0 -> 'hours', '[12, 18]'::jsonb, 'and is no longer shown as free');
select throws_ok($$select * from public.appointments$$, '42501', null, 'visitors cannot read appointments');
reset role;
select results_eq($$select full_name, phone, email, status from public.appointments$$,
  $$values ('Ана Иванова', '+359888123456', 'ana@test.bg', 'pending')$$, 'saved clean, without the bot');

-- ---------------------------------------------------------------- limits
set local role anon;
select pg_temp.book(1, 12);
select lives_ok($$select public.book_appointment(pg_temp.day(1), 18, 'Ана Иванова', '0888 123 456', 'ana@test.bg',
  p_procedure => ' Тест процедура ')$$, 'a procedure can be chosen');
reset role;
select is(array(select procedure_name from public.appointments order by hour), array['', '', 'Тест процедура'],
  'the procedure is saved; without one it is empty');
set local role anon;
select throws_ok($$select pg_temp.book(2, 10)$$, 'P0001', 'too_many_requests',
  'a fourth coming appointment for one number is refused');
select pg_temp.book(2, 10, '0888 000 001'), pg_temp.book(2, 12, '0888 000 002');
select throws_ok($$select pg_temp.book(2, 18, '0888 000 003')$$, 'P0001', 'too_many_requests',
  'the sixth request in an hour from one address is refused');
reset role;
delete from public.appointments where phone <> '+359888123456' or hour <> 10;
insert into public.appointments (day, hour, full_name, phone, email, status)
select pg_temp.day(-5), 10, 'Ана Иванова', '+359888000000', 'a@test.bg', 'rejected' from generate_series(1, 39);
set local role anon;
select pg_temp.from_ip('203.0.113.9');
select throws_ok($$select pg_temp.book(2, 18, '0888 000 004')$$, 'P0001', 'bookings_full',
  'more than 40 requests a day are refused');
reset role;
delete from public.appointments where phone = '+359888000000';

-- ---------------------------------------------------------------- only the admin decides
create temp table appt as select id from public.appointments;
grant select on appt to authenticated;
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok(q, '42501', 'admin_only', 'another account: ' || q) from unnest(array[
  'select public.admin_list_appointments()', 'select public.admin_work_hours()',
  'select public.admin_set_work_hours(array[pg_temp.day(1)], array[10])',
  'select public.admin_decide_appointment((select id from appt), ''confirmed'')',
  'select public.admin_delete_appointment((select id from appt))',
  'select public.admin_mark_appointments_seen(array(select id from appt))',
  'select public.admin_appointment_notified((select id from appt), ''confirmed'')',
  'select public.admin_google_link()', 'select public.admin_save_google_link('''')']) q;
reset role;
select pg_temp.login('33333333-3333-3333-3333-333333333333', 'aal1');
select throws_ok($$select public.admin_list_appointments()$$, '42501', 'admin_only',
  'the admin without the second factor');
reset role;

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(public.admin_list_appointments() -> 0 ->> 'seen', 'false', 'a new request is not seen');
select is((public.admin_list_appointments() -> 0 ->> 'startsAt')::timestamptz,
  (pg_temp.day(1) + time '10:00') at time zone 'Europe/Sofia', 'the start is studio time');
select is(public.admin_list_appointments() -> 0 ->> 'procedure', '', 'the list has the procedure');
select ok(not (public.admin_list_appointments() -> 0) ? 'senderHash', 'the list has no sender hash');
select public.admin_mark_appointments_seen(array(select id from appt));
select is(public.admin_list_appointments() -> 0 ->> 'seen', 'true', 'opened requests are seen');
select is(public.admin_work_hours() -> 0 -> 'booked', '[10]'::jsonb, 'the admin sees which hours are booked');

select throws_ok($$select public.admin_set_work_hours(array[pg_temp.day(1)], array[12])$$,
  'P0001', 'has_bookings', 'a booked hour cannot be closed');
select throws_ok($$select public.admin_set_work_hours(array[pg_temp.day(1)], array[]::int[])$$,
  'P0001', 'has_bookings', 'a day with a booking cannot be cleared');
select throws_ok($$select public.admin_set_work_days(array[pg_temp.day(1)], false)$$,
  'P0001', 'has_bookings', 'nor from an admin page that is still open from before');
select lives_ok($$select public.admin_set_work_hours(array[pg_temp.day(1)], array[10, 11])$$,
  'other hours of that day can change');

select throws_ok($$select public.admin_delete_appointment((select id from appt))$$,
  'P0001', 'still_active', 'a coming request cannot be deleted without an answer');
select throws_ok($$select public.admin_decide_appointment((select id from appt), 'cancelled')$$,
  'P0001', 'already_decided', 'a pending request is refused, not cancelled');
select throws_ok($$select public.admin_decide_appointment((select id from appt), null)$$,
  'P0001', 'already_decided', 'a missing decision is rejected');
select lives_ok($$select public.admin_decide_appointment((select id from appt), 'confirmed')$$, 'confirm');
select throws_ok($$select public.admin_decide_appointment((select id from appt), 'rejected')$$,
  'P0001', 'already_decided', 'a second answer is not possible');
select is(public.admin_list_appointments() -> 0 ->> 'notified', 'false', 'Google does not know yet');
select public.admin_appointment_notified((select id from appt), 'rejected');
select is(public.admin_list_appointments() -> 0 ->> 'notified', 'false', 'another decision does not count');
select public.admin_appointment_notified((select id from appt), 'confirmed');
select is(public.admin_list_appointments() -> 0 ->> 'notified', 'true', 'delivered');
select is(public.list_open_hours() -> 0 -> 'hours', '[11]'::jsonb, 'a confirmed hour is taken');
select lives_ok($$select public.admin_decide_appointment((select id from appt), 'cancelled')$$,
  'a confirmed appointment can be cancelled');
select is(public.admin_list_appointments() -> 0 ->> 'notified', 'false', 'the cancellation is not delivered yet');
select is(public.list_open_hours() -> 0 -> 'hours', '[10, 11]'::jsonb, 'a cancelled hour is free again');
select lives_ok($$select pg_temp.book(1, 10, '0888 000 005')$$, 'and can be booked by someone else');
select lives_ok($$select public.admin_delete_appointment((select id from appt))$$, 'a cancelled one can be deleted');
select throws_ok($$select public.admin_delete_appointment((select id from appt))$$, 'P0002', 'not_found',
  'it is gone');
reset role;

-- ---------------------------------------------------------------- past visits and 30 days
insert into public.appointments (day, hour, full_name, phone, email, status, created_at, sender_hash) values
  (pg_temp.day(-31), 10, 'Стара Заявка', '+359888777001', 'a@test.bg', 'confirmed', now() - interval '40 days', null),
  (pg_temp.day(-30), 10, 'Скорошна Заявка', '+359888777002', 'a@test.bg', 'pending', now() - interval '40 days', 'x');
set local role anon;
select ok(public.keepalive() is not null, 'the daily ping works');
reset role;
select is(array(select phone from public.appointments where phone like '+359888777%'),
  array['+359888777002'], 'appointments are deleted 30 days after their day');
select is((select sender_hash from public.appointments where phone = '+359888777002'), null,
  'the sender hash is cleared after a day');
truncate appt;
insert into appt select id from public.appointments where phone = '+359888777002';
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select throws_ok($$select public.admin_decide_appointment((select id from appt), 'confirmed')$$,
  'P0001', 'too_late', 'a past hour cannot be confirmed');
select lives_ok($$select public.admin_delete_appointment((select id from appt))$$, 'a past one can be deleted');

-- ---------------------------------------------------------------- Google link
select matches(public.admin_google_link() ->> 'secret', '^[0-9a-f]{64}$', 'the key is random');
select is(public.admin_google_link() ->> 'url', '', 'not connected at first');
select throws_ok(format('select public.admin_save_google_link(%L)', u), '22023', 'invalid_url', 'refused: ' || u)
from unnest(array['https://evil.example/macros/s/AKfycbx1234567890/exec',
  'http://script.google.com/macros/s/AKfycbx1234567890/exec',
  'https://script.google.com/macros/s/AKfycbx1234567890/dev',
  'https://script.google.com.evil.bg/macros/s/AKfycbx1234567890/exec']) u;
select public.admin_save_google_link(' https://script.google.com/macros/s/AKfycbx_12-34567890/exec ');
select is(public.admin_google_link() ->> 'url', 'https://script.google.com/macros/s/AKfycbx_12-34567890/exec',
  'the address is saved');

-- ---------------------------------------------------------------- history of the hours
reset role;
delete from public.content_history where section = 'work_days';
insert into public.content_history (section, snapshot, tx, changed_at)
values ('work_days', public.content_section_snapshot('work_days'), 1, now() - interval '1 hour');
create temp table snap as select id, snapshot from public.content_history where section = 'work_days';
grant select on snap to authenticated;
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select public.admin_set_work_hours(array[pg_temp.day(4)], array[15]);
select is(public.admin_restore_history((select id from snap)), 'work_days', 'restored');
reset role;
select is(public.content_section_snapshot('work_days'), (select snapshot from snap),
  'the days come back with their hours');
select is((select count(*)::int from public.appointments where status = 'pending'), 1,
  'restoring the days leaves the appointments');
insert into public.content_history (section, snapshot, tx, changed_at)
values ('work_days', jsonb_build_object('work_days', jsonb_build_array(
  jsonb_build_object('day', pg_temp.day(6), 'created_at', now()))), 2, now() + interval '1 hour');
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select lives_ok($$select public.admin_restore_history((select max(id) from snap) + 0) $$, 'again');
reset role;
create temp table old as select max(id) as id from public.content_history where tx = 2;
grant select on old to authenticated;
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select lives_ok($$select public.admin_restore_history((select id from old))$$,
  'an entry from before the hours existed can still be restored');
reset role;
select is((select count(*)::int from public.work_hours), 0, 'its days have no hours');

select * from finish();
rollback;
