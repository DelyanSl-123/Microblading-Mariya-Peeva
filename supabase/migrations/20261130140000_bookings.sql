-- Stage 2 – booking calendar with admin approval.
--
-- Data model
--   * availability_slots – the start times the admin (Maria) opens for booking.
--   * bookings           – a client's request for one slot: pending → confirmed / cancelled.
--
-- Security model
--   * Everything goes through the functions below; the API roles get no INSERT / UPDATE /
--     DELETE privileges on the tables at all.
--   * Anyone (anon too) can call public.free_slots(): it returns ONLY start times of free
--     future slots – never who booked what.
--   * Booking needs an account (auth.uid()). A client sees and cancels only her own bookings.
--   * Only an admin (public.is_admin()) opens / removes slots and confirms / cancels bookings,
--     and only she sees the client's name, phone and e-mail.
--   * Double booking is impossible: a partial UNIQUE index allows one active
--     (pending or confirmed) booking per slot, so two parallel requests cannot both win.
--   * Times are stored as timestamptz; the studio's wall clock is Europe/Sofia.
--   * A slot has a state: open (bookable), blocked (shown as busy) or review. When the admin
--     cancels a confirmed booking she chooses open or blocked; when a CLIENT cancels a confirmed
--     booking the slot goes to review and stays busy until the admin decides.
--   * A client can only create a request and cancel her own – nothing else (no edits).

create type public.booking_status as enum ('pending', 'confirmed', 'cancelled');
create type public.slot_state as enum ('open', 'blocked', 'review');

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table public.availability_slots (
  id bigint generated always as identity primary key,
  starts_at timestamptz not null
    constraint availability_slots_starts_at_key unique,
  state public.slot_state not null default 'open',
  created_at timestamptz not null default now(),
  -- Whole minutes only, so the same wall-clock time cannot be added twice with seconds noise.
  constraint availability_slots_whole_minute
    check (starts_at = date_trunc('minute', starts_at))
);

comment on table public.availability_slots is
  'Start times opened for booking by the admin. Managed only through admin_* functions.';

create table public.bookings (
  id bigint generated always as identity primary key,
  -- NULL after the admin removed a slot that only had cancelled bookings (history is kept).
  slot_id bigint references public.availability_slots (id) on delete set null,
  starts_at timestamptz not null,
  client_id uuid not null references public.profiles (id) on delete cascade,
  service text not null
    constraint bookings_service_check check (service in (
      'microblading', 'powder-brows', 'combo-brows', 'aquarelle-lips', 'eyeliner', 'refresh',
      'consultation')),
  phone text not null
    constraint bookings_phone_format check (phone ~ '^\+?[0-9 ]{6,20}$'),
  note text not null default ''
    constraint bookings_note_len check (char_length(note) <= 500),
  status public.booking_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bookings is
  'Booking requests. Created with book_slot(), status changed with admin_set_booking_status() '
  'or cancel_my_booking().';

-- The double-booking guard: at most one pending/confirmed booking per slot.
create unique index bookings_one_active_per_slot
  on public.bookings (slot_id)
  where status in ('pending', 'confirmed');

create index bookings_client_id_idx on public.bookings (client_id);
create index bookings_starts_at_idx on public.bookings (starts_at);

alter table public.availability_slots enable row level security;
alter table public.bookings enable row level security;

revoke all on table public.availability_slots from anon, authenticated;
revoke all on table public.bookings from anon, authenticated;
-- Read access for defence in depth (the app uses the functions); rows are filtered by RLS.
grant select on table public.availability_slots to authenticated;
grant select on table public.bookings to authenticated;

create policy "slots: admin reads"
  on public.availability_slots for select
  to authenticated
  using ((select public.is_admin()));

create policy "bookings: read own, admin reads all"
  on public.bookings for select
  to authenticated
  using (client_id = (select auth.uid()) or (select public.is_admin()));

-- A slot that still has an active booking cannot be removed (cancel the booking first).
create function public.availability_slots_before_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.bookings b
    where b.slot_id = old.id and b.status in ('pending', 'confirmed')
  ) then
    raise exception 'slot_has_booking' using errcode = 'P0001',
      hint = 'Cancel the booking before removing the slot.';
  end if;
  return old;
end;
$$;

revoke all on function public.availability_slots_before_delete() from public;

create trigger availability_slots_before_delete
  before delete on public.availability_slots
  for each row execute function public.availability_slots_before_delete();

-- ---------------------------------------------------------------------------------------------
-- Settings shared by the functions
-- ---------------------------------------------------------------------------------------------

-- How far ahead slots are shown / can be opened, and the max active bookings per client.
create function public.booking_settings()
returns table (horizon_days int, max_active_per_client int, min_lead interval)
language sql
immutable
set search_path = ''
as $$
  select 120, 3, interval '2 hours';
$$;

revoke all on function public.booking_settings() from public;

-- ---------------------------------------------------------------------------------------------
-- Public: free slots (anon + authenticated)
-- ---------------------------------------------------------------------------------------------

-- Start times of free, bookable slots between two studio-local dates (inclusive).
-- SECURITY DEFINER because anon has no access to the tables; it returns nothing personal.
create function public.free_slots(p_from date default null, p_to date default null)
returns table (slot_id bigint, starts_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.starts_at
  from public.availability_slots s
  cross join public.booking_settings() cfg
  where s.state = 'open'
    and s.starts_at > now() + cfg.min_lead
    and s.starts_at < (current_date + cfg.horizon_days + 1)::timestamp at time zone 'Europe/Sofia'
    and (p_from is null or s.starts_at >= p_from::timestamp at time zone 'Europe/Sofia')
    and (p_to is null or s.starts_at < (p_to + 1)::timestamp at time zone 'Europe/Sofia')
    and not exists (
      select 1 from public.bookings b
      where b.slot_id = s.id and b.status in ('pending', 'confirmed')
    )
  order by s.starts_at
  limit 1000;
$$;

comment on function public.free_slots(date, date) is
  'Public calendar: start times of free future slots. Returns no personal data.';
revoke all on function public.free_slots(date, date) from public;
grant execute on function public.free_slots(date, date) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Client: book, list own, cancel own
-- ---------------------------------------------------------------------------------------------

create function public.book_slot(
  p_slot_id bigint,
  p_service text,
  p_phone text,
  p_note text default ''
)
returns public.bookings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_slot public.availability_slots;
  v_cfg record;
  v_phone text := btrim(regexp_replace(coalesce(p_phone, ''), '\s+', ' ', 'g'));
  v_note text := btrim(coalesce(p_note, ''));
  v_booking public.bookings;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select * into v_cfg from public.booking_settings();

  -- Lock the slot row: parallel requests for the same slot are serialised here, and the
  -- unique index below is the final guard.
  select * into v_slot from public.availability_slots where id = p_slot_id for update;
  if v_slot.id is null then
    raise exception 'slot_not_found' using errcode = 'P0002';
  end if;
  if v_slot.state <> 'open' then
    raise exception 'slot_taken' using errcode = 'P0001';
  end if;
  if v_slot.starts_at <= now() + v_cfg.min_lead then
    raise exception 'slot_in_past' using errcode = 'P0001';
  end if;

  if (select count(*) from public.bookings b
      where b.client_id = v_uid and b.status in ('pending', 'confirmed')
        and b.starts_at > now()) >= v_cfg.max_active_per_client then
    raise exception 'too_many_bookings' using errcode = 'P0001';
  end if;

  begin
    insert into public.bookings (slot_id, starts_at, client_id, service, phone, note)
    values (v_slot.id, v_slot.starts_at, v_uid, p_service, v_phone, v_note)
    returning * into v_booking;
  exception when unique_violation then
    raise exception 'slot_taken' using errcode = 'P0001';
  end;

  -- Remember the phone on the profile when the client had none yet (pre-fills next time).
  update public.profiles set phone = v_phone where id = v_uid and phone is null;
  return v_booking;
end;
$$;

comment on function public.book_slot(bigint, text, text, text) is
  'Signed-in client requests a free slot. Raises slot_taken when it is no longer free.';
revoke all on function public.book_slot(bigint, text, text, text) from public;
grant execute on function public.book_slot(bigint, text, text, text) to authenticated;

create function public.my_bookings()
returns table (
  id bigint,
  starts_at timestamptz,
  service text,
  note text,
  status public.booking_status,
  created_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select b.id, b.starts_at, b.service, b.note, b.status, b.created_at
  from public.bookings b
  where b.client_id = (select auth.uid())
  order by b.starts_at desc
  limit 100;
$$;

comment on function public.my_bookings() is 'The signed-in client''s own bookings, newest first.';
revoke all on function public.my_bookings() from public;
grant execute on function public.my_bookings() to authenticated;

create function public.cancel_my_booking(p_booking_id bigint)
returns public.bookings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  select * into v_booking from public.bookings b
   where b.id = p_booking_id
     and b.client_id = (select auth.uid())
     and b.status in ('pending', 'confirmed')
     and b.starts_at > now()
  for update;

  if v_booking.id is null then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;

  -- A confirmed time was planned for her: the admin decides whether it is offered again.
  if v_booking.status = 'confirmed' then
    update public.availability_slots set state = 'review' where id = v_booking.slot_id;
  end if;

  update public.bookings
     set status = 'cancelled', updated_at = now()
   where id = v_booking.id
  returning * into v_booking;
  return v_booking;
end;
$$;

comment on function public.cancel_my_booking(bigint) is
  'Client cancels her own future booking. Pending: the slot is free again. Confirmed: the slot '
  'waits for the admin''s decision (state review).';
revoke all on function public.cancel_my_booking(bigint) from public;
grant execute on function public.cancel_my_booking(bigint) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin: open / remove slots, see bookings with contact details, confirm / cancel
-- ---------------------------------------------------------------------------------------------

create function public.assert_admin()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not coalesce((select public.is_admin()), false) then
    raise exception 'admin_only' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.assert_admin() from public;
grant execute on function public.assert_admin() to authenticated;

-- Opens slots on one studio-local date, e.g. admin_add_slots('2026-12-03', '{09:00,13:00}').
-- Existing times are skipped. Returns the number of new slots.
create function public.admin_add_slots(p_date date, p_times time[])
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg record;
  v_count int;
begin
  perform public.assert_admin();
  select * into v_cfg from public.booking_settings();
  if p_date is null or p_times is null or cardinality(p_times) = 0 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if cardinality(p_times) > 24 then
    raise exception 'too_many_times' using errcode = '22023';
  end if;
  if p_date < (now() at time zone 'Europe/Sofia')::date
     or p_date > current_date + v_cfg.horizon_days then
    raise exception 'date_out_of_range' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_times) t where t <> date_trunc('minute', t)::time) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  insert into public.availability_slots (starts_at)
  select (p_date + t)::timestamp at time zone 'Europe/Sofia'
  from (select distinct unnest(p_times) as t) times
  where (p_date + t)::timestamp at time zone 'Europe/Sofia' > now()
  on conflict (starts_at) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.admin_add_slots(date, time[]) is
  'Admin opens start times (Europe/Sofia) on a date. Duplicates and past times are skipped.';
revoke all on function public.admin_add_slots(date, time[]) from public;
grant execute on function public.admin_add_slots(date, time[]) to authenticated;

create function public.admin_delete_slot(p_slot_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  delete from public.availability_slots where id = p_slot_id;
  if not found then
    raise exception 'slot_not_found' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.admin_delete_slot(bigint) is
  'Admin removes a slot. Refused (slot_has_booking) while it has a pending/confirmed booking.';
revoke all on function public.admin_delete_slot(bigint) from public;
grant execute on function public.admin_delete_slot(bigint) to authenticated;

-- Every slot from a studio-local date on, with its active booking and the client's contacts.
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
  booked_at timestamptz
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
           p.full_name, b.phone, u.email::text, b.created_at
    from public.availability_slots s
    left join public.bookings b
      on b.slot_id = s.id and b.status in ('pending', 'confirmed')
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
  'Admin calendar: slots with their active booking and the client''s contact details.';
revoke all on function public.admin_schedule(date, int) from public;
grant execute on function public.admin_schedule(date, int) to authenticated;

-- pending → confirmed | cancelled, confirmed → cancelled. On cancel, p_release decides whether
-- the slot is offered again (true) or shown as busy (false).
create function public.admin_set_booking_status(
  p_booking_id bigint,
  p_status public.booking_status,
  p_release boolean default true
)
returns public.bookings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  perform public.assert_admin();
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  if not (
    (v_booking.status = 'pending' and p_status in ('confirmed', 'cancelled'))
    or (v_booking.status = 'confirmed' and p_status = 'cancelled')
  ) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;

  update public.bookings
     set status = p_status, updated_at = now()
   where id = p_booking_id
  returning * into v_booking;

  if p_status = 'cancelled' then
    update public.availability_slots
       set state = case when coalesce(p_release, true) then 'open' else 'blocked' end::public.slot_state
     where id = v_booking.slot_id;
  end if;
  return v_booking;
end;
$$;

comment on function public.admin_set_booking_status(bigint, public.booking_status, boolean) is
  'Admin approves (confirmed) or cancels a booking; on cancel she chooses free (release) or busy.';
revoke all on function public.admin_set_booking_status(bigint, public.booking_status, boolean)
  from public;
grant execute on function public.admin_set_booking_status(bigint, public.booking_status, boolean)
  to authenticated;

-- Shows a slot without an active booking as free (open) or busy (blocked); also answers the
-- "review" question after a client cancelled a confirmed booking.
create function public.admin_set_slot_state(p_slot_id bigint, p_state public.slot_state)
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
    where b.slot_id = p_slot_id and b.status in ('pending', 'confirmed')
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

comment on function public.admin_set_slot_state(bigint, public.slot_state) is
  'Admin marks a free slot as open (bookable) or blocked (shown as busy).';
revoke all on function public.admin_set_slot_state(bigint, public.slot_state) from public;
grant execute on function public.admin_set_slot_state(bigint, public.slot_state) to authenticated;
