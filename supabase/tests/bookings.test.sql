-- pgTAP tests for the booking calendar: slots, bookings, RLS, double-booking guard, admin flow.
begin;
select plan(71);

-- ---------------------------------------------------------------- fixtures (as postgres)
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'ana@test.bg', '{"full_name": "Ана Иванова"}'),
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg',
     '{"full_name": "Боби", "phone": "0888 111 222"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

-- Studio-local dates used below (always in the future, inside the booking horizon).
create function pg_temp.day(n int) returns date language sql stable as $$
  select (now() at time zone 'Europe/Sofia')::date + n;
$$;
grant execute on function pg_temp.day(int) to anon, authenticated;

-- ---------------------------------------------------------------- schema & privileges
select has_table('public', 'availability_slots', 'availability_slots table exists');
select has_table('public', 'bookings', 'bookings table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.availability_slots'::regclass),
  'RLS is enabled on availability_slots');
select ok((select relrowsecurity from pg_class where oid = 'public.bookings'::regclass),
  'RLS is enabled on bookings');
select has_index('public', 'bookings', 'bookings_one_active_per_slot',
  'partial unique index guards against double booking');
select table_privs_are('public', 'availability_slots', 'anon', array[]::text[],
  'anon has no privileges on slots');
select table_privs_are('public', 'bookings', 'anon', array[]::text[],
  'anon has no privileges on bookings');
select table_privs_are('public', 'bookings', 'authenticated', array['SELECT'],
  'authenticated can only SELECT bookings (writes go through functions)');
select function_privs_are('public', 'free_slots', array['date', 'date'], 'anon',
  array['EXECUTE'], 'anon can read the public calendar');
select function_privs_are('public', 'book_slot', array['bigint', 'text', 'text', 'text'], 'anon',
  array[]::text[], 'anon cannot book');
select function_privs_are('public', 'admin_set_slot_state', array['bigint', 'slot_state'],
  'anon', array[]::text[], 'anon cannot block or free slots');
select function_privs_are('public', 'admin_add_slots', array['date', 'time without time zone[]'],
  'anon', array[]::text[], 'anon cannot open slots');

-- ---------------------------------------------------------------- admin opens slots
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(public.admin_add_slots(pg_temp.day(3), '{09:00,13:00,13:00}'), 2,
  'admin opens two slots (duplicate times in one call are merged)');
select is(public.admin_add_slots(pg_temp.day(3), '{09:00,15:30}'), 1,
  'an already open time is skipped');
select is(public.admin_add_slots(pg_temp.day(4), '{10:30}'), 1, 'admin opens a slot on another day');
select is(
  (select to_char(starts_at at time zone 'Europe/Sofia', 'HH24:MI')
     from public.admin_schedule() order by starts_at limit 1),
  '09:00', 'times are stored in the studio time zone (Europe/Sofia)');
select is((select count(*)::int from public.admin_schedule()), 4, 'admin sees all her slots');
select throws_ok($$select public.admin_add_slots(pg_temp.day(-1), '{09:00}')$$,
  '22023', 'date_out_of_range', 'a past date is rejected');
select throws_ok($$select public.admin_add_slots(pg_temp.day(400), '{09:00}')$$,
  '22023', 'date_out_of_range', 'a date beyond the horizon is rejected');
select throws_ok($$select public.admin_add_slots(pg_temp.day(3), '{}')$$,
  '22023', 'invalid_input', 'an empty list of times is rejected');
select throws_ok($$select public.admin_add_slots(pg_temp.day(3), '{09:00:30}')$$,
  '22023', 'invalid_input', 'times with seconds are rejected');
reset role;

-- ---------------------------------------------------------------- anon: public calendar only
select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select is((select count(*)::int from public.free_slots()), 4, 'anon sees the 4 free slots');
select is(
  (select count(*)::int from public.free_slots(pg_temp.day(4), pg_temp.day(4))), 1,
  'free_slots() filters by studio-local date range');
select throws_ok('select * from public.availability_slots', '42501', null,
  'anon cannot read the slots table');
select throws_ok('select * from public.bookings', '42501', null, 'anon cannot read bookings');
select throws_ok($$select public.book_slot(1, 'microblading', '0888123456')$$, '42501', null,
  'anon cannot book a slot');
reset role;

-- ---------------------------------------------------------------- client Ана books
create temp table ids as
  select slot_id, row_number() over (order by starts_at) as n from public.free_slots();
grant select on ids to authenticated, anon;
select pg_temp.login('11111111-1111-1111-1111-111111111111');

select is(
  (public.book_slot((select slot_id from ids where n = 1), 'microblading', ' 0888  123 456 ',
    'Първи път')).status::text,
  'pending', 'a signed-in client books a free slot – status is pending');
select is((select phone from public.bookings limit 1), '0888 123 456',
  'the phone is normalised');
select throws_ok(
  $$select public.book_slot((select slot_id from ids where n = 1), 'powder-brows', '0888123456')$$,
  'P0001', 'slot_taken', 'the same slot cannot be booked twice');
select throws_ok(
  $$select public.book_slot((select slot_id from ids where n = 2), 'nails', '0888123456')$$,
  '23514', null, 'an unknown service is rejected');
select throws_ok(
  $$select public.book_slot((select slot_id from ids where n = 2), 'eyeliner', '<script>')$$,
  '23514', null, 'an invalid phone is rejected');
select throws_ok(
  $$select public.book_slot((select slot_id from ids where n = 2), 'eyeliner', '0888123456',
    repeat('я', 501))$$,
  '23514', null, 'a note over 500 characters is rejected');
select throws_ok($$select public.book_slot(999999, 'eyeliner', '0888123456')$$,
  'P0002', 'slot_not_found', 'an unknown slot is rejected');
select is((select count(*)::int from public.free_slots()), 3, 'the booked slot is no longer free');
select is((select count(*)::int from public.my_bookings()), 1, 'Ана sees her booking');
select throws_ok($$select public.admin_add_slots(pg_temp.day(5), '{09:00}')$$,
  '42501', 'admin_only', 'a client cannot open slots');
select throws_ok(
  $$select public.admin_set_booking_status((select max(id) from public.bookings), 'confirmed')$$,
  '42501', 'admin_only', 'a client cannot confirm her own booking');
select throws_ok($$select * from public.admin_schedule()$$, '42501', 'admin_only',
  'a client cannot see the admin schedule (other clients'' contacts)');
select throws_ok($$insert into public.bookings (slot_id, starts_at, client_id, service, phone)
                   values (1, now(), auth.uid(), 'eyeliner', '0888123456')$$,
  '42501', null, 'a client cannot insert bookings directly');
select throws_ok($$update public.bookings set status = 'confirmed'$$, '42501', null,
  'a client cannot update bookings directly');
select throws_ok($$delete from public.bookings$$, '42501', null,
  'a client cannot delete bookings');
select throws_ok(
  $$select public.admin_set_slot_state((select slot_id from ids where n = 2), 'blocked')$$,
  '42501', 'admin_only', 'a client cannot block or free slots');
reset role;
select is((select phone from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  '0888 123 456', 'the phone is remembered on a profile that had none');
create temp table ana as
  select id from public.bookings where client_id = '11111111-1111-1111-1111-111111111111';
grant select on ana to authenticated;

-- ---------------------------------------------------------------- client Боби: isolation
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is((select count(*)::int from public.bookings), 0, 'Боби cannot see Ана''s booking');
select is((select count(*)::int from public.my_bookings()), 0, 'my_bookings() is empty for Боби');
select throws_ok(
  $$select public.cancel_my_booking((select id from ana))$$,
  'P0002', 'booking_not_found', 'Боби cannot cancel Ана''s booking');
select lives_ok(
  $$select public.book_slot((select slot_id from ids where n = 2), 'eyeliner', '0888 111 222');
    select public.book_slot((select slot_id from ids where n = 3), 'eyeliner', '0888 111 222');
    select public.book_slot((select slot_id from ids where n = 4), 'eyeliner', '0888 111 222')$$,
  'a client can hold up to 3 active bookings');
reset role;
create temp table bobi as
  select i.n, b.id from public.bookings b join ids i on i.slot_id = b.slot_id
  where b.client_id = '22222222-2222-2222-2222-222222222222';
grant select on bobi to authenticated;

-- ---------------------------------------------------------------- admin approves / cancels
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (select client_email from public.admin_schedule() where client_name = 'Ана Иванова'),
  'ana@test.bg', 'admin sees the client''s name and e-mail');
select is(
  (public.admin_set_booking_status(
    (select id from public.bookings where client_id = '11111111-1111-1111-1111-111111111111'),
    'confirmed')).status::text,
  'confirmed', 'admin confirms a pending booking');
select throws_ok(
  $$select public.admin_set_booking_status(
    (select id from public.bookings where client_id = '11111111-1111-1111-1111-111111111111'),
    'pending')$$,
  'P0001', 'invalid_transition', 'a confirmed booking cannot go back to pending');
select throws_ok(
  $$select public.admin_delete_slot((select slot_id from ids where n = 1))$$,
  'P0001', 'slot_has_booking', 'a slot with an active booking cannot be removed');
select is(
  (public.admin_set_booking_status(
    (select id from public.bookings where client_id = '11111111-1111-1111-1111-111111111111'),
    'cancelled')).status::text,
  'cancelled', 'admin cancels a confirmed booking');
select is((select count(*)::int from public.free_slots() where slot_id = (select slot_id from ids where n = 1)),
  1, 'a cancelled booking frees the slot again');
select lives_ok($$select public.admin_delete_slot((select slot_id from ids where n = 1))$$,
  'a slot with only cancelled bookings can be removed');

-- cancelling a confirmed booking: the admin chooses "free" or "busy"
select lives_ok(
  $$select public.admin_set_booking_status((select id from bobi where n = 2), 'confirmed');
    select public.admin_set_booking_status((select id from bobi where n = 3), 'confirmed')$$,
  'admin confirms two of Боби''s bookings');
select is(
  (public.admin_set_booking_status((select id from bobi where n = 2), 'cancelled', false)).status::text,
  'cancelled', 'admin cancels a confirmed booking and keeps the time busy');
select is(
  (select slot_state::text from public.admin_schedule() where slot_id = (select slot_id from ids where n = 2)),
  'blocked', 'the slot is blocked');
select is((select count(*)::int from public.free_slots() where slot_id = (select slot_id from ids where n = 2)),
  0, 'a blocked slot is not shown as free');
select throws_ok(
  $$select public.admin_set_slot_state((select slot_id from ids where n = 3), 'open')$$,
  'P0001', 'slot_has_booking', 'a slot with an active booking cannot be re-opened');
select throws_ok(
  $$select public.admin_set_slot_state((select slot_id from ids where n = 2), 'review')$$,
  '22023', 'invalid_input', 'review is set only by a client''s cancellation');
reset role;

select pg_temp.login('11111111-1111-1111-1111-111111111111');
select throws_ok(
  $$select public.book_slot((select slot_id from ids where n = 2), 'eyeliner', '0888123456')$$,
  'P0001', 'slot_taken', 'a blocked slot cannot be booked');
reset role;

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (public.admin_set_slot_state((select slot_id from ids where n = 2), 'open')).state::text,
  'open', 'admin opens the blocked slot again');
select is((select count(*)::int from public.free_slots() where slot_id = (select slot_id from ids where n = 2)),
  1, 'the re-opened slot is free');
reset role;
select is(
  (select slot_id from public.bookings where client_id = '11111111-1111-1111-1111-111111111111'),
  null, 'the cancelled booking is kept as history after its slot is removed');

-- ---------------------------------------------------------------- client cancels her own
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is((public.cancel_my_booking((select id from bobi where n = 4))).status::text,
  'cancelled', 'a client cancels her own pending booking');
select is((select count(*)::int from public.free_slots() where slot_id = (select slot_id from ids where n = 4)),
  1, 'a cancelled pending booking frees the slot at once');
select is((public.cancel_my_booking((select id from bobi where n = 3))).status::text,
  'cancelled', 'a client cancels her own confirmed booking');
select is((select count(*)::int from public.free_slots() where slot_id = (select slot_id from ids where n = 3)),
  0, 'a slot of a cancelled confirmed booking stays busy until the admin decides');
select throws_ok($$select public.cancel_my_booking((select id from bobi where n = 3))$$,
  'P0002', 'booking_not_found', 'an already cancelled booking cannot be cancelled again');
reset role;

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (select slot_state::text from public.admin_schedule() where slot_id = (select slot_id from ids where n = 3)),
  'review', 'admin sees the slot waiting for her decision');
select is(
  (public.admin_set_slot_state((select slot_id from ids where n = 3), 'blocked')).state::text,
  'blocked', 'admin decides to keep it busy');
reset role;

select * from finish();
rollback;
