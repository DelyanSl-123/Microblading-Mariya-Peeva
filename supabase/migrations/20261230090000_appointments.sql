-- Online booking by the hour (Delyan, 2026-12-29).
--
-- * The admin picks the open hours of every work day (whole hours, the first one at 10:00).
-- * Visitors see the free hours on the home page and ask for one with a name, a phone and an
--   e-mail; no account. The hour is taken at once and stays "pending" until the admin decides.
-- * The admin confirms or refuses it, and can cancel a confirmed one. A refused or cancelled hour
--   is free again. Every appointment is deleted 30 days after its day, or by hand.
-- * E-mails to the client and the events in the admin's Google Calendar go through a small Google
--   Apps Script in the admin's own Google account (docs/supabase.md): google_link keeps its
--   address and key, and appointments.notified_status says which decision was delivered.
--
-- The old tables availability_slots and bookings are not used (see *_work_days_phone_booking.sql).

-- ---------------------------------------------------------------------------------------------
-- Working hours
-- ---------------------------------------------------------------------------------------------

-- The first and the last start of a visit. To change the last one: a new migration with another
-- number here and LAST_HOUR in frontend/src/lib/appointments.ts.
create function public.first_work_hour() returns int
language sql immutable set search_path = '' as $$ select 10 $$;
create function public.last_work_hour() returns int
language sql immutable set search_path = '' as $$ select 18 $$;
revoke all on function public.first_work_hour() from public;
revoke all on function public.last_work_hour() from public;

create table public.work_hours (
  day date not null references public.work_days (day) on delete cascade,
  hour smallint not null check (hour between 0 and 23),
  primary key (day, hour)
);

comment on table public.work_hours is
  'Hours (Europe/Sofia) open for booking on a work day. Read via list_open_hours(), changed via admin_set_work_hours().';

alter table public.work_hours enable row level security;
revoke all on table public.work_hours from anon, authenticated;

create trigger content_history before insert or update or delete or truncate
  on public.work_hours for each statement execute function public.record_content_history('work_days');

-- The moment a visit starts.
create function public.hour_start(p_day date, p_hour int) returns timestamptz
language sql stable set search_path = '' as $$
  select (p_day + make_time(p_hour, 0, 0)) at time zone 'Europe/Sofia';
$$;
revoke all on function public.hour_start(date, int) from public;

-- ---------------------------------------------------------------------------------------------
-- Appointments
-- ---------------------------------------------------------------------------------------------

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  day date not null,
  hour smallint not null check (hour between 0 and 23),
  full_name text not null check (char_length(full_name) between 3 and 100),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email text not null check (char_length(email) <= 254),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'rejected', 'cancelled')),
  decided_at timestamptz,
  -- opened by the admin (the dot in the menu is for the others)
  seen_at timestamptz,
  -- the last decision that reached the client's e-mail and the Google Calendar
  notified_status text check (notified_status in ('confirmed', 'rejected', 'cancelled')),
  -- hashed address, only for the hourly limit; cleared after a day
  sender_hash text
);

comment on table public.appointments is
  'Hours asked for on the site. Written by book_appointment(), read by the admin_* functions only; deleted 30 days after the day.';

-- One client per hour, whatever happens in parallel.
create unique index appointments_one_per_hour on public.appointments (day, hour)
  where status in ('pending', 'confirmed');

alter table public.appointments enable row level security;
revoke all on table public.appointments from anon, authenticated;

create function public.prune_appointments()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.appointments
  where day < (now() at time zone 'Europe/Sofia')::date - 30;
  update public.appointments set sender_hash = null
  where sender_hash is not null and created_at < now() - interval '1 day';
$$;
comment on function public.prune_appointments() is
  'Deletes appointments 30 days after their day and the sender hashes older than a day.';
revoke all on function public.prune_appointments() from public;

-- Public calendar: every work day from today to +180 with the hours that can still be booked:
-- [{"day": "2027-01-05", "hours": [10, 11]}]. Nothing personal; a full day has an empty list.
create function public.list_open_hours()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'hours', (
           select coalesce(jsonb_agg(h.hour order by h.hour), '[]'::jsonb)
           from public.work_hours h
           where h.day = d.day
             and public.hour_start(h.day, h.hour) > now()
             and not exists (select 1 from public.appointments a
                             where a.day = h.day and a.hour = h.hour
                               and a.status in ('pending', 'confirmed')))) order by d.day), '[]'::jsonb)
  from public.work_days d
  where d.day between (now() at time zone 'Europe/Sofia')::date
                  and (now() at time zone 'Europe/Sofia')::date + 180;
$$;
comment on function public.list_open_hours() is
  'Public calendar: the work days, today to +180, each with its free hours.';
revoke all on function public.list_open_hours() from public;
grant execute on function public.list_open_hours() to anon, authenticated;

-- Errors (the page shows a text for each): invalid_name, invalid_phone, invalid_email,
-- hour_taken (not open, already taken or in the past), too_many_requests (5 an hour from one
-- address, 3 coming appointments for one number) and bookings_full (40 requests a day).
create function public.book_appointment(
  p_day date,
  p_hour int,
  p_name text,
  p_phone text,
  p_email text,
  p_website text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_phone text := public.normalize_phone(p_phone);
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_today date := (now() at time zone 'Europe/Sofia')::date;
  v_ip text;
  v_hash text;
begin
  -- Hidden field only bots fill in: answer as if it was saved.
  if coalesce(p_website, '') <> '' then
    return;
  end if;
  if char_length(v_name) not between 3 and 100 or v_name !~ '^\S+( \S+)+$' or v_name ~ '[<>]' then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if v_phone is null then
    raise exception 'invalid_phone' using errcode = '22023';
  end if;
  if char_length(v_email) > 254
     or v_email !~ '^[^@\s<>"'',;:()]+@[^@\s<>"'',;:()]+\.[^@\s<>"'',;:().]{2,}$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;

  -- Cloudflare in front of Supabase sets cf-connecting-ip itself; a visitor cannot fake it.
  begin
    v_ip := nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip';
  exception when others then
    v_ip := null;
  end;
  if v_ip is not null then
    v_hash := encode(sha256(convert_to('appointment:' || v_ip, 'UTF8')), 'hex');
  end if;

  -- One at a time (also with admin_set_work_hours), so nothing slips past the checks below.
  perform pg_advisory_xact_lock(hashtext('public.appointments'));
  perform public.prune_appointments();

  if p_day is null or p_hour is null or p_day > v_today + 180
     or not exists (select 1 from public.work_hours h where h.day = p_day and h.hour = p_hour)
     or public.hour_start(p_day, p_hour) <= now()
     or exists (select 1 from public.appointments a where a.day = p_day and a.hour = p_hour
                and a.status in ('pending', 'confirmed')) then
    raise exception 'hour_taken' using errcode = 'P0001';
  end if;
  if (select count(*) from public.appointments a
      where a.sender_hash = v_hash and a.created_at > now() - interval '1 hour') >= 5
     or (select count(*) from public.appointments a
         where a.phone = v_phone and a.day >= v_today
           and a.status in ('pending', 'confirmed')) >= 3 then
    raise exception 'too_many_requests' using errcode = 'P0001';
  end if;
  if (select count(*) from public.appointments a
      where a.created_at > now() - interval '1 day') >= 40 then
    raise exception 'bookings_full' using errcode = 'P0001';
  end if;

  insert into public.appointments (day, hour, full_name, phone, email, sender_hash)
  values (p_day, p_hour, v_name, v_phone, v_email, v_hash);
end;
$$;
comment on function public.book_appointment(date, int, text, text, text, text) is
  'Public form "Запази час": takes a free hour until the admin confirms or refuses it.';
revoke all on function public.book_appointment(date, int, text, text, text, text) from public;
grant execute on function public.book_appointment(date, int, text, text, text, text)
  to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin: hours
-- ---------------------------------------------------------------------------------------------

-- [{"day", "hours": [10, 11], "booked": [10]}] from today on; booked = pending or confirmed.
create function public.admin_work_hours()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'day', d.day,
             'hours', (select coalesce(jsonb_agg(h.hour order by h.hour), '[]'::jsonb)
                       from public.work_hours h where h.day = d.day),
             'booked', (select coalesce(jsonb_agg(a.hour order by a.hour), '[]'::jsonb)
                        from public.appointments a
                        where a.day = d.day and a.status in ('pending', 'confirmed')))
           order by d.day)
    from public.work_days d
    where d.day >= (now() at time zone 'Europe/Sofia')::date), '[]'::jsonb);
end;
$$;
comment on function public.admin_work_hours() is
  'Admin only: the coming work days with their open and booked hours.';
revoke all on function public.admin_work_hours() from public;
grant execute on function public.admin_work_hours() to authenticated;

-- Sets the open hours of up to 62 days at once (the same hours for all) and marks them as work
-- days. No hours = the days are not work days any more. An hour with a pending or confirmed
-- appointment cannot be closed (has_bookings): it has to be refused or cancelled first, so the
-- client gets an e-mail.
create function public.admin_set_work_hours(p_days date[], p_hours int[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Sofia')::date;
begin
  perform public.assert_admin();
  if p_days is null or p_hours is null or cardinality(p_days) not between 1 and 62
     or array_position(p_days, null) is not null or array_position(p_hours, null) is not null
     or cardinality(p_hours) > 24
     or exists (select 1 from unnest(p_hours) h
                where h not between public.first_work_hour() and public.last_work_hour()) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_days) d where d < v_today or d > v_today + 365) then
    raise exception 'date_out_of_range' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.appointments'));
  if exists (select 1 from public.appointments a
             where a.day = any (p_days) and a.status in ('pending', 'confirmed')
               and public.hour_start(a.day, a.hour) > now()
               and not (a.hour = any (p_hours))) then
    raise exception 'has_bookings' using errcode = 'P0001';
  end if;

  if cardinality(p_hours) = 0 then
    delete from public.work_days w where w.day = any (p_days);
    return;
  end if;
  insert into public.work_days (day) select distinct d from unnest(p_days) d
  on conflict (day) do nothing;
  delete from public.work_hours h where h.day = any (p_days) and not (h.hour = any (p_hours));
  insert into public.work_hours (day, hour)
  select distinct d, h from unnest(p_days) d cross join unnest(p_hours) h
  on conflict do nothing;
end;
$$;
comment on function public.admin_set_work_hours(date[], int[]) is
  'Admin only: opens these hours on these days (max 62); no hours clears the days.';
revoke all on function public.admin_set_work_hours(date[], int[]) from public;
grant execute on function public.admin_set_work_hours(date[], int[]) to authenticated;

-- An admin page still open from before this change calls admin_set_work_days(): clearing a day
-- there must not lose appointments either.
create function public.work_days_keep_booked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('app.restoring_history', true) is distinct from 'on'
     and exists (select 1 from public.appointments a
                 where a.day = old.day and a.status in ('pending', 'confirmed')
                   and public.hour_start(a.day, a.hour) > now()) then
    raise exception 'has_bookings' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
revoke all on function public.work_days_keep_booked() from public;
create trigger work_days_keep_booked before delete on public.work_days
  for each row execute function public.work_days_keep_booked();

-- ---------------------------------------------------------------------------------------------
-- Admin: appointments
-- ---------------------------------------------------------------------------------------------

create function public.admin_list_appointments()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.id,
             'createdAt', a.created_at,
             'startsAt', public.hour_start(a.day, a.hour),
             'name', a.full_name,
             'phone', a.phone,
             'email', a.email,
             'status', a.status,
             'seen', a.seen_at is not null,
             'notified', a.notified_status is not distinct from a.status)
           order by a.day, a.hour, a.created_at)
    from public.appointments a
    where a.day >= (now() at time zone 'Europe/Sofia')::date - 30), '[]'::jsonb);
end;
$$;
comment on function public.admin_list_appointments() is
  'Admin only: coming appointments and those of the last 30 days, by time.';
revoke all on function public.admin_list_appointments() from public;
grant execute on function public.admin_list_appointments() to authenticated;

create function public.admin_mark_appointments_seen(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.appointments a set seen_at = now()
  where a.id = any (p_ids) and a.seen_at is null;
end;
$$;
comment on function public.admin_mark_appointments_seen(uuid[]) is
  'Admin only: these requests were opened, so the dot in the menu goes away.';
revoke all on function public.admin_mark_appointments_seen(uuid[]) from public;
grant execute on function public.admin_mark_appointments_seen(uuid[]) to authenticated;

-- confirmed / rejected: a pending request. cancelled: a confirmed one. Only before the visit.
create function public.admin_decide_appointment(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.appointments;
begin
  perform public.assert_admin();
  select * into a from public.appointments x where x.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if public.hour_start(a.day, a.hour) <= now() then
    raise exception 'too_late' using errcode = 'P0001';
  end if;
  if not coalesce((a.status = 'pending' and p_status in ('confirmed', 'rejected'))
                  or (a.status = 'confirmed' and p_status = 'cancelled'), false) then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  update public.appointments x
  set status = p_status, decided_at = now(), seen_at = coalesce(x.seen_at, now())
  where x.id = p_id;
end;
$$;
comment on function public.admin_decide_appointment(uuid, text) is
  'Admin only: confirms or refuses a request, or cancels a confirmed appointment.';
revoke all on function public.admin_decide_appointment(uuid, text) from public;
grant execute on function public.admin_decide_appointment(uuid, text) to authenticated;

create function public.admin_appointment_notified(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.appointments a set notified_status = a.status
  where a.id = p_id and a.status = p_status and a.status <> 'pending';
end;
$$;
comment on function public.admin_appointment_notified(uuid, text) is
  'Admin only: the e-mail and the calendar change for this decision were delivered.';
revoke all on function public.admin_appointment_notified(uuid, text) from public;
grant execute on function public.admin_appointment_notified(uuid, text) to authenticated;

-- A coming pending or confirmed appointment has to be refused or cancelled first (the client is
-- told by e-mail); everything else can be deleted.
create function public.admin_delete_appointment(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.appointments;
begin
  perform public.assert_admin();
  select * into a from public.appointments x where x.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if a.status in ('pending', 'confirmed') and public.hour_start(a.day, a.hour) > now() then
    raise exception 'still_active' using errcode = 'P0001';
  end if;
  delete from public.appointments x where x.id = p_id;
end;
$$;
comment on function public.admin_delete_appointment(uuid) is
  'Admin only: deletes a past, refused or cancelled appointment for good.';
revoke all on function public.admin_delete_appointment(uuid) from public;
grant execute on function public.admin_delete_appointment(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin: the Google Apps Script that sends the e-mails and writes the calendar
-- ---------------------------------------------------------------------------------------------

create table public.google_link (
  id boolean primary key default true check (id),
  script_url text not null default '',
  -- shared only with the script; whoever has it can send e-mails through it
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
comment on table public.google_link is
  'Address and key of the Apps Script in the admin''s Google account. Admin functions only.';
alter table public.google_link enable row level security;
revoke all on table public.google_link from anon, authenticated;
insert into public.google_link default values;

create function public.admin_google_link()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return (select jsonb_build_object('url', g.script_url, 'secret', g.secret)
          from public.google_link g);
end;
$$;
comment on function public.admin_google_link() is
  'Admin only: address and key of the Google script.';
revoke all on function public.admin_google_link() from public;
grant execute on function public.admin_google_link() to authenticated;

-- An empty address disconnects Google.
create function public.admin_save_google_link(p_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := btrim(coalesce(p_url, ''));
begin
  perform public.assert_admin();
  if v_url <> '' and v_url !~
     '^https://script\.google\.com/(a/macros/[A-Za-z0-9.-]+|macros)/s/[A-Za-z0-9_-]{10,200}/exec$' then
    raise exception 'invalid_url' using errcode = '22023';
  end if;
  update public.google_link set script_url = v_url where id;
end;
$$;
comment on function public.admin_save_google_link(text) is
  'Admin only: saves the /exec address of the Google script; empty disconnects it.';
revoke all on function public.admin_save_google_link(text) from public;
grant execute on function public.admin_save_google_link(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- History of changes: the hours are part of the section "Работни дни"
-- ---------------------------------------------------------------------------------------------

create or replace function public.content_section_snapshot(p_section text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_section
    when 'home' then jsonb_build_object(
      'home_content', coalesce((select jsonb_agg(to_jsonb(t) order by t.id)
                                from public.home_content t), '[]'::jsonb))
    when 'photos' then jsonb_build_object(
      'site_photos', coalesce((select jsonb_agg(to_jsonb(t) order by t.position, t.id)
                               from public.site_photos t), '[]'::jsonb))
    when 'reviews' then jsonb_build_object(
      'site_reviews', coalesce((select jsonb_agg(to_jsonb(t) order by t.review_date desc, t.id)
                                from public.site_reviews t), '[]'::jsonb))
    when 'prices' then jsonb_build_object(
      'price_groups', coalesce((select jsonb_agg(to_jsonb(t) order by t.position, t.id)
                                from public.price_groups t), '[]'::jsonb),
      'price_items', coalesce((select jsonb_agg(to_jsonb(t) order by t.group_id, t.position, t.id)
                               from public.price_items t), '[]'::jsonb))
    when 'procedures' then jsonb_build_object(
      'procedures', coalesce((select jsonb_agg(to_jsonb(t) order by t.position, t.id)
                              from public.procedures t), '[]'::jsonb))
    when 'about' then jsonb_build_object(
      'about_content', coalesce((select jsonb_agg(to_jsonb(t) order by t.id)
                                 from public.about_content t), '[]'::jsonb),
      'about_points', coalesce((select jsonb_agg(to_jsonb(t) order by t.position, t.id)
                                from public.about_points t), '[]'::jsonb))
    when 'faq' then jsonb_build_object(
      'faq_items', coalesce((select jsonb_agg(to_jsonb(t) order by t.position, t.id)
                             from public.faq_items t), '[]'::jsonb))
    when 'work_days' then jsonb_build_object(
      'work_days', coalesce((select jsonb_agg(to_jsonb(t) order by t.day)
                             from public.work_days t), '[]'::jsonb),
      'work_hours', coalesce((select jsonb_agg(to_jsonb(t) order by t.day, t.hour)
                              from public.work_hours t), '[]'::jsonb))
  end;
$$;

create or replace function public.admin_restore_history(p_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.content_history;
  s jsonb;
begin
  perform public.assert_admin();
  select * into h from public.content_history where id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  s := h.snapshot;
  case h.section
    when 'home' then
      delete from public.home_content where true;
      insert into public.home_content
        select * from jsonb_populate_recordset(null::public.home_content, s -> 'home_content');
    when 'photos' then
      delete from public.site_photos where true;
      insert into public.site_photos overriding system value
        select * from jsonb_populate_recordset(null::public.site_photos, s -> 'site_photos');
    when 'reviews' then
      delete from public.site_reviews where true;
      insert into public.site_reviews overriding system value
        select * from jsonb_populate_recordset(null::public.site_reviews, s -> 'site_reviews');
    when 'prices' then
      delete from public.price_groups where true;
      insert into public.price_groups overriding system value
        select * from jsonb_populate_recordset(null::public.price_groups, s -> 'price_groups');
      insert into public.price_items overriding system value
        select * from jsonb_populate_recordset(null::public.price_items, s -> 'price_items');
    when 'procedures' then
      delete from public.procedures where true;
      insert into public.procedures overriding system value
        select * from jsonb_populate_recordset(null::public.procedures, s -> 'procedures');
    when 'about' then
      delete from public.about_points where true;
      delete from public.about_content where true;
      insert into public.about_content
        select * from jsonb_populate_recordset(null::public.about_content, s -> 'about_content');
      insert into public.about_points overriding system value
        select * from jsonb_populate_recordset(null::public.about_points, s -> 'about_points');
    when 'faq' then
      delete from public.faq_items where true;
      insert into public.faq_items overriding system value
        select * from jsonb_populate_recordset(null::public.faq_items, s -> 'faq_items');
    when 'work_days' then
      -- the coming appointments stay as they are, even when their day is not in the old state
      perform set_config('app.restoring_history', 'on', true);
      delete from public.work_days where true;
      perform set_config('app.restoring_history', '', true);
      insert into public.work_days
        select * from jsonb_populate_recordset(null::public.work_days, s -> 'work_days');
      -- entries from before the hours existed have no 'work_hours': the days come back without hours
      insert into public.work_hours
        select * from jsonb_populate_recordset(null::public.work_hours, s -> 'work_hours');
  end case;
  return h.section;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- The daily ping also deletes the old appointments
-- ---------------------------------------------------------------------------------------------

create or replace function public.keepalive()
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.prune_consultations();
  perform public.prune_appointments();
  return now();
end;
$$;
comment on function public.keepalive() is
  'Health/keep-alive probe for the daily GitHub Actions ping. Deletes expired consultation requests and appointments and returns the server time.';
