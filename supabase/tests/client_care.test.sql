-- pgTAP tests for client care: completed procedures with notes, my_bookings(), admin_procedures(),
-- the "correction" service and the client_preferences table with its RLS.
begin;
select plan(48);

-- ---------------------------------------------------------------- fixtures (as postgres)
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'ana@test.bg', '{"full_name": "Ана Иванова"}'),
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg', '{"full_name": "Боби"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

-- Past slots + bookings are created directly (book_slot() only takes future slots).
insert into public.availability_slots (id, starts_at) overriding system value values
  (901, date_trunc('minute', now()) - interval '30 days'),
  (902, date_trunc('minute', now()) - interval '2 hours'),
  (903, date_trunc('minute', now()) - interval '1 day'),
  (904, date_trunc('minute', now()) + interval '5 days'),
  (905, date_trunc('minute', now()) - interval '3 days'),
  (906, date_trunc('minute', now()) + interval '6 days');
insert into public.bookings (id, slot_id, starts_at, client_id, service, phone, status)
  overriding system value
  select v.id, v.slot, s.starts_at, v.client::uuid, v.service, '0888123456',
         v.status::public.booking_status
  from (values
    (801, 901, '11111111-1111-1111-1111-111111111111', 'microblading', 'confirmed'),
    (802, 902, '11111111-1111-1111-1111-111111111111', 'correction', 'confirmed'),
    (803, 903, '22222222-2222-2222-2222-222222222222', 'aquarelle-lips', 'pending'),
    (804, 904, '22222222-2222-2222-2222-222222222222', 'eyeliner', 'confirmed'),
    (805, 905, '22222222-2222-2222-2222-222222222222', 'eyeliner', 'cancelled')
  ) as v(id, slot, client, service, status)
  join public.availability_slots s on s.id = v.slot;

-- ---------------------------------------------------------------- schema & privileges
select has_column('public', 'bookings', 'procedure_notes', 'bookings have procedure notes');
select has_column('public', 'bookings', 'completed_at', 'bookings have completed_at');
select has_table('public', 'client_preferences', 'client_preferences table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.client_preferences'::regclass),
  'RLS is enabled on client_preferences');
select table_privs_are('public', 'client_preferences', 'anon', array[]::text[],
  'anon has no privileges on preferences');
select table_privs_are('public', 'client_preferences', 'authenticated', array['SELECT'],
  'authenticated has table-wide SELECT only (writes are per column)');
select function_privs_are('public', 'admin_complete_booking', array['bigint', 'text'], 'anon',
  array[]::text[], 'anon cannot complete bookings');
select function_privs_are('public', 'admin_procedures', array['integer'], 'anon',
  array[]::text[], 'anon cannot list procedures');
select function_privs_are('public', 'client_preferences_json', array['uuid'], 'authenticated',
  array[]::text[], 'the preferences helper is not callable through the API');
select throws_ok(
  $$insert into public.bookings (starts_at, client_id, service, phone, status)
    values (now(), '11111111-1111-1111-1111-111111111111', 'eyeliner', '0888123456', 'completed')$$,
  '23514', null, 'a completed booking needs completed_at');

-- ---------------------------------------------------------------- anon
select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select throws_ok('select * from public.client_preferences', '42501', null,
  'anon cannot read preferences');
select throws_ok('select * from public.admin_procedures()', '42501', null,
  'anon cannot call admin_procedures()');
reset role;

-- ---------------------------------------------------------------- client cannot complete
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select throws_ok($$select public.admin_complete_booking(801, 'x')$$, '42501', 'admin_only',
  'a client cannot mark her own booking as completed');
select throws_ok($$select * from public.admin_procedures()$$, '42501', 'admin_only',
  'a client cannot list procedures');
select throws_ok($$update public.bookings set procedure_notes = 'hack'$$, '42501', null,
  'a client cannot write procedure notes directly');
reset role;

-- ---------------------------------------------------------------- admin completes
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is((select count(*)::int from public.admin_procedures()), 3,
  'admin_procedures() lists the 3 started, not cancelled bookings');
select is((select count(*)::int from public.admin_procedures() where booking_id = 804), 0,
  'a future booking is not in admin_procedures()');
select is((select count(*)::int from public.admin_procedures(7)), 2,
  'p_days limits how far back admin_procedures() looks');
select is(
  (select r.status::text from public.admin_complete_booking(801,
     '  Форма: мека дъга. Пигмент: топъл кафяв.  ') r),
  'completed', 'admin marks a started confirmed booking as completed');
select is((select procedure_notes from public.bookings where id = 801),
  'Форма: мека дъга. Пигмент: топъл кафяв.', 'the notes are saved trimmed');
select isnt((select completed_at from public.bookings where id = 801), null,
  'completed_at is set');
select is((select r.status::text from public.admin_complete_booking(803) r), 'completed',
  'a started pending booking can be completed too (forgotten confirmation)');
select is((select procedure_notes from public.bookings where id = 803), '',
  'completing without notes keeps them empty');
select throws_ok($$select public.admin_complete_booking(804, 'рано')$$, 'P0001',
  'not_started_yet', 'a future booking cannot be completed');
select throws_ok($$select public.admin_complete_booking(805)$$, 'P0001', 'invalid_transition',
  'a cancelled booking cannot be completed');
select throws_ok($$select public.admin_complete_booking(999999)$$, 'P0002', 'booking_not_found',
  'an unknown booking is rejected');
select throws_ok($$select public.admin_complete_booking(801, repeat('я', 1001))$$, '23514', null,
  'notes over 1000 characters are rejected');
select is(
  (select r.procedure_notes from public.admin_complete_booking(801, 'Нови бележки') r),
  'Нови бележки', 'admin edits the notes of a completed booking');
select is(
  (select r.procedure_notes from public.admin_complete_booking(801, null) r),
  'Нови бележки', 'null notes keep the existing notes');
select throws_ok($$select public.admin_set_booking_status(801, 'cancelled')$$, 'P0001',
  'invalid_transition', 'a completed booking cannot be cancelled');
select throws_ok($$select public.admin_set_slot_state(901, 'open')$$, 'P0001',
  'slot_has_booking', 'the slot of a completed procedure cannot be re-opened');
select is(
  (select status::text from public.admin_schedule(((now() - interval '2 days') at time zone 'Europe/Sofia')::date, 5)
     where slot_id = 903),
  'completed', 'admin_schedule() shows the completed booking on its slot');
reset role;

-- ---------------------------------------------------------------- client reads her history
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is(
  (select procedure_notes from public.my_bookings() where id = 801),
  'Нови бележки', 'the client reads the notes of her completed procedure');
select is(
  (select status::text from public.my_bookings() where id = 801),
  'completed', 'my_bookings() returns the completed status');
select is((select count(*)::int from public.my_bookings()), 2,
  'my_bookings() returns only her own bookings');
reset role;

-- ---------------------------------------------------------------- preferences
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select lives_ok(
  $$insert into public.client_preferences (client_id, brow_shape, color_tone, allergies, reminders)
    values (auth.uid(), 'soft-arch', 'medium', '  Алергия към никел ', false)$$,
  'a client saves her own preferences');
select is((select allergies from public.client_preferences), 'Алергия към никел',
  'free text is trimmed');
select lives_ok(
  $$insert into public.client_preferences (client_id, brow_shape, contact_channel)
    values (auth.uid(), 'straight', 'viber')
    on conflict (client_id) do update
      set brow_shape = excluded.brow_shape, contact_channel = excluded.contact_channel$$,
  'a client updates her preferences with an upsert');
select is((select brow_shape || '/' || contact_channel from public.client_preferences),
  'straight/viber', 'the upsert changed her row');
select throws_ok(
  $$insert into public.client_preferences (client_id) values
    ('22222222-2222-2222-2222-222222222222')$$,
  '42501', null, 'a client cannot create preferences for someone else');
select throws_ok(
  $$update public.client_preferences set brow_shape = 'tattoo'$$, '23514', null,
  'an unknown brow shape is rejected');
select throws_ok(
  $$update public.client_preferences set notes = repeat('я', 501)$$, '23514', null,
  'notes over 500 characters are rejected');
select throws_ok($$delete from public.client_preferences$$, '42501', null,
  'a client cannot delete preferences');
reset role;

select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is((select count(*)::int from public.client_preferences), 0,
  'Боби cannot read Ана''s preferences');
select is_empty(
  $$update public.client_preferences set notes = 'hack'
    where client_id = '11111111-1111-1111-1111-111111111111' returning 1$$,
  'Боби cannot change Ана''s preferences');
reset role;

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (select client_preferences ->> 'allergies' from public.admin_procedures() where booking_id = 801),
  'Алергия към никел', 'admin sees the client''s allergies next to her procedure');
select is_empty(
  $$update public.client_preferences set notes = 'admin edit' returning 1$$,
  'admin can read but not change a client''s preferences');
reset role;

-- ---------------------------------------------------------------- correction service
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select lives_ok(
  $$select public.book_slot(906, 'correction', '0888123456')$$,
  'the correction service can be booked');
reset role;

select * from finish();
rollback;
