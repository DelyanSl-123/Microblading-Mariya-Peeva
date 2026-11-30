-- Stage 3b – client care in "Моят профил": procedure history, the last procedure with the
-- admin's notes, the correction / refresh reminder and the client's saved preferences.
--
-- Security model (same principles as the bookings migration)
--   * Bookings are still changed only through functions. Only the admin marks a booking as
--     carried out (completed) and writes the procedure notes the client then reads.
--   * client_preferences: a client reads, creates and edits ONLY her own row (RLS); the admin
--     can read every row (she needs allergies before a procedure) but cannot change them.
--   * anon has no access to any of it.

-- ---------------------------------------------------------------------------------------------
-- Bookings: completed status, procedure notes, "correction" service
-- ---------------------------------------------------------------------------------------------

alter table public.bookings
  add column procedure_notes text not null default ''
    constraint bookings_procedure_notes_len check (char_length(procedure_notes) <= 1000),
  add column completed_at timestamptz,
  add constraint bookings_completed_at_matches_status
    check ((status = 'completed') = (completed_at is not null));

comment on column public.bookings.procedure_notes is
  'Written by the admin when the procedure is done (what was done, aftercare). The client sees it.';

-- The correction included in the price can now be booked as its own service.
alter table public.bookings drop constraint bookings_service_check;
alter table public.bookings add constraint bookings_service_check check (service in (
  'microblading', 'powder-brows', 'combo-brows', 'aquarelle-lips', 'eyeliner', 'correction',
  'refresh', 'consultation'));

-- ---------------------------------------------------------------------------------------------
-- Saved preferences (one row per client)
-- ---------------------------------------------------------------------------------------------

create table public.client_preferences (
  client_id uuid primary key references public.profiles (id) on delete cascade,
  brow_shape text
    constraint client_preferences_brow_shape check (brow_shape in (
      'natural', 'soft-arch', 'straight', 'high-arch', 'unsure')),
  color_tone text
    constraint client_preferences_color_tone check (color_tone in (
      'light', 'medium', 'dark', 'unsure')),
  preferred_time text
    constraint client_preferences_preferred_time check (preferred_time in (
      'morning', 'afternoon', 'evening', 'any')),
  contact_channel text
    constraint client_preferences_contact_channel check (contact_channel in (
      'phone', 'sms', 'viber', 'email')),
  allergies text not null default ''
    constraint client_preferences_allergies_len check (char_length(allergies) <= 500),
  notes text not null default ''
    constraint client_preferences_notes_len check (char_length(notes) <= 500),
  reminders boolean not null default true,
  updated_at timestamptz not null default now()
);

comment on table public.client_preferences is
  'Client''s saved preferences. Edited by the client herself; the admin can only read them.';
comment on column public.client_preferences.reminders is
  'Consent to correction / refresh reminders by e-mail (sending comes in a later stage).';

alter table public.client_preferences enable row level security;

revoke all on table public.client_preferences from anon, authenticated;
grant select on table public.client_preferences to authenticated;
grant insert (client_id, brow_shape, color_tone, preferred_time, contact_channel, allergies,
              notes, reminders)
  on table public.client_preferences to authenticated;
-- client_id is listed because an upsert sets every sent column; RLS keeps it = auth.uid().
grant update (client_id, brow_shape, color_tone, preferred_time, contact_channel, allergies,
              notes, reminders)
  on table public.client_preferences to authenticated;

create policy "preferences: read own, admin reads all"
  on public.client_preferences for select
  to authenticated
  using (client_id = (select auth.uid()) or (select public.is_admin()));

create policy "preferences: create own"
  on public.client_preferences for insert
  to authenticated
  with check (client_id = (select auth.uid()));

create policy "preferences: update own"
  on public.client_preferences for update
  to authenticated
  using (client_id = (select auth.uid()))
  with check (client_id = (select auth.uid()));

-- No DELETE: the row goes away with the profile (ON DELETE CASCADE).

create function public.client_preferences_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.allergies := btrim(coalesce(new.allergies, ''));
  new.notes := btrim(coalesce(new.notes, ''));
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.client_preferences_before_write() from public;

create trigger client_preferences_before_write
  before insert or update on public.client_preferences
  for each row execute function public.client_preferences_before_write();

-- Preferences of a client as JSON for the admin views (null when she saved none).
create function public.client_preferences_json(p_client_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(cp) - 'client_id'
  from public.client_preferences cp
  where cp.client_id = p_client_id
    and (select public.is_admin());
$$;

revoke all on function public.client_preferences_json(uuid) from public;

-- ---------------------------------------------------------------------------------------------
-- Client: own bookings now include the completion and the admin's notes
-- ---------------------------------------------------------------------------------------------

drop function public.my_bookings();

create function public.my_bookings()
returns table (
  id bigint,
  starts_at timestamptz,
  service text,
  note text,
  status public.booking_status,
  created_at timestamptz,
  procedure_notes text,
  completed_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select b.id, b.starts_at, b.service, b.note, b.status, b.created_at, b.procedure_notes,
         b.completed_at
  from public.bookings b
  where b.client_id = (select auth.uid())
  order by b.starts_at desc
  limit 200;
$$;

comment on function public.my_bookings() is
  'The signed-in client''s own bookings (incl. completed procedures and notes), newest first.';
revoke all on function public.my_bookings() from public;
grant execute on function public.my_bookings() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin: mark a procedure as carried out, write / edit its notes, list recent procedures
-- ---------------------------------------------------------------------------------------------

-- pending | confirmed (already started) → completed, with notes; on a completed booking it only
-- updates the notes (p_notes null keeps them).
create function public.admin_complete_booking(p_booking_id bigint, p_notes text default null)
returns public.bookings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
  v_notes text := btrim(p_notes);
begin
  perform public.assert_admin();
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;

  if v_booking.status in ('pending', 'confirmed') then
    if v_booking.starts_at > now() then
      raise exception 'not_started_yet' using errcode = 'P0001';
    end if;
    update public.bookings
       set status = 'completed', completed_at = now(),
           procedure_notes = coalesce(v_notes, procedure_notes), updated_at = now()
     where id = p_booking_id
    returning * into v_booking;
  elsif v_booking.status = 'completed' then
    update public.bookings
       set procedure_notes = coalesce(v_notes, procedure_notes), updated_at = now()
     where id = p_booking_id
    returning * into v_booking;
  else
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  return v_booking;
end;
$$;

comment on function public.admin_complete_booking(bigint, text) is
  'Admin marks a started booking as carried out (or edits the notes of a completed one).';
revoke all on function public.admin_complete_booking(bigint, text) from public;
grant execute on function public.admin_complete_booking(bigint, text) to authenticated;

-- Bookings that already started in the last p_days days: still to be marked, and completed.
create function public.admin_procedures(p_days int default 90)
returns table (
  booking_id bigint,
  starts_at timestamptz,
  status public.booking_status,
  service text,
  note text,
  procedure_notes text,
  completed_at timestamptz,
  client_name text,
  client_phone text,
  client_email text,
  client_preferences jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
    select b.id, b.starts_at, b.status, b.service, b.note, b.procedure_notes, b.completed_at,
           p.full_name, b.phone, u.email::text, public.client_preferences_json(b.client_id)
    from public.bookings b
    left join public.profiles p on p.id = b.client_id
    left join auth.users u on u.id = b.client_id
    where b.status in ('pending', 'confirmed', 'completed')
      and b.starts_at <= now()
      and b.starts_at > now() - make_interval(days => least(greatest(coalesce(p_days, 90), 1), 730))
    order by b.starts_at desc
    limit 500;
end;
$$;

comment on function public.admin_procedures(int) is
  'Admin: recent bookings that already started – to mark as carried out, or completed with notes.';
revoke all on function public.admin_procedures(int) from public;
grant execute on function public.admin_procedures(int) to authenticated;

-- The schedule now also shows a completed booking on its slot and the client's preferences.
drop function public.admin_schedule(date, int);

create function public.admin_schedule(p_from date default null, p_days int default 60)
returns table (
  slot_id bigint,
  starts_at timestamptz,
  slot_state public.slot_state,
  booking_id bigint,
  status public.booking_status,
  service text,
  note text,
  client_name text,
  client_phone text,
  client_email text,
  booked_at timestamptz,
  client_preferences jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from date := coalesce(p_from, (now() at time zone 'Europe/Sofia')::date);
begin
  perform public.assert_admin();
  return query
    select s.id, s.starts_at, s.state, b.id, b.status, b.service, b.note,
           p.full_name, b.phone, u.email::text, b.created_at,
           public.client_preferences_json(b.client_id)
    from public.availability_slots s
    left join lateral (
      select * from public.bookings x
      where x.slot_id = s.id and x.status in ('pending', 'confirmed', 'completed')
      order by x.status = 'completed', x.created_at desc
      limit 1
    ) b on true
    left join public.profiles p on p.id = b.client_id
    left join auth.users u on u.id = b.client_id
    where s.starts_at >= v_from::timestamp at time zone 'Europe/Sofia'
      and s.starts_at < (v_from + least(greatest(coalesce(p_days, 60), 1), 366))::timestamp
                          at time zone 'Europe/Sofia'
    order by s.starts_at
    limit 1000;
end;
$$;

comment on function public.admin_schedule(date, int) is
  'Admin calendar: slots with their booking, the client''s contact details and preferences.';
revoke all on function public.admin_schedule(date, int) from public;
grant execute on function public.admin_schedule(date, int) to authenticated;

-- A slot whose procedure was carried out keeps it: it cannot be re-opened or blocked.
create or replace function public.admin_set_slot_state(p_slot_id bigint, p_state public.slot_state)
returns public.availability_slots
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_slot public.availability_slots;
begin
  perform public.assert_admin();
  if p_state is null or p_state = 'review' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.bookings b
    where b.slot_id = p_slot_id and b.status in ('pending', 'confirmed', 'completed')
  ) then
    raise exception 'slot_has_booking' using errcode = 'P0001';
  end if;
  update public.availability_slots set state = p_state where id = p_slot_id
  returning * into v_slot;
  if v_slot.id is null then
    raise exception 'slot_not_found' using errcode = 'P0002';
  end if;
  return v_slot;
end;
$$;
