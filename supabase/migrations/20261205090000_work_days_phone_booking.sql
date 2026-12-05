-- Phone-only booking (Delyan, 2026-12-05).
--
-- * No more online booking and no client accounts: the site shows only the days Maria works,
--   and a time is booked by phone.
-- * New: public.work_days (the admin marks days), public.list_work_days() for the public
--   calendar and public.admin_set_work_days() for the admin page.
-- * The online booking and client-care functions are removed from the API. Their tables
--   (availability_slots, bookings, client_preferences) and any data in them are kept, but the
--   API roles lose every privilege on them.
-- * Accounts can no longer be created through Supabase Auth unless the e-mail was invited with
--   public.invite_admin() first (a second lock next to "Allow new users to sign up = off").

-- ---------------------------------------------------------------------------------------------
-- Work days
-- ---------------------------------------------------------------------------------------------

create table public.work_days (
  day date primary key,
  created_at timestamptz not null default now()
);

comment on table public.work_days is
  'Studio-local dates on which Maria works. Read via list_work_days(), changed via admin_set_work_days().';

alter table public.work_days enable row level security;
revoke all on table public.work_days from anon, authenticated;

-- Public calendar: work days from today (Sofia) up to 180 days ahead. Dates only, nothing personal.
create function public.list_work_days(p_from date default null, p_to date default null)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  select w.day
  from public.work_days w
  where w.day >= (now() at time zone 'Europe/Sofia')::date
    and w.day <= (now() at time zone 'Europe/Sofia')::date + 180
    and (p_from is null or w.day >= p_from)
    and (p_to is null or w.day <= p_to)
  order by w.day
  limit 400;
$$;

comment on function public.list_work_days(date, date) is
  'Public calendar: the days Maria works, today to +180 days.';
revoke all on function public.list_work_days(date, date) from public;
grant execute on function public.list_work_days(date, date) to anon, authenticated;

-- Admin: marks (p_working = true) or clears (false) up to 62 days at once, today to +365 days.
-- Returns how many days actually changed.
create function public.admin_set_work_days(p_days date[], p_working boolean)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Sofia')::date;
  v_changed int;
begin
  perform public.assert_admin();
  if p_days is null or p_working is null or cardinality(p_days) = 0
     or cardinality(p_days) > 62 or array_position(p_days, null) is not null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_days) d where d < v_today or d > v_today + 365) then
    raise exception 'date_out_of_range' using errcode = '22023';
  end if;

  if p_working then
    insert into public.work_days (day)
    select distinct d from unnest(p_days) d
    on conflict (day) do nothing;
  else
    delete from public.work_days w where w.day = any (p_days);
  end if;
  get diagnostics v_changed = row_count;
  return v_changed;
end;
$$;

comment on function public.admin_set_work_days(date[], boolean) is
  'Admin only: marks or clears work days (max 62 per call, today to +365).';
revoke all on function public.admin_set_work_days(date[], boolean) from public;
grant execute on function public.admin_set_work_days(date[], boolean) to authenticated;

-- Old past days are useless to the public calendar; drop them once a day is in the past
-- whenever the admin edits, so the table stays tiny. (Kept simple: no cron needed.)
create function public.work_days_prune()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.work_days where day < (now() at time zone 'Europe/Sofia')::date - 31;
  return null;
end;
$$;

revoke all on function public.work_days_prune() from public;

create trigger work_days_prune
  after insert on public.work_days
  for each statement execute function public.work_days_prune();

-- ---------------------------------------------------------------------------------------------
-- Online booking and client care: out of the API
-- ---------------------------------------------------------------------------------------------

drop function public.free_slots(date, date);
drop function public.book_slot(bigint, text, text, text);
drop function public.my_bookings();
drop function public.cancel_my_booking(bigint);
drop function public.admin_add_slots(date, time[]);
drop function public.admin_delete_slot(bigint);
drop function public.admin_schedule(date, int);
drop function public.admin_set_booking_status(bigint, public.booking_status, boolean);
drop function public.admin_set_slot_state(bigint, public.slot_state);
drop function public.admin_complete_booking(bigint, text);
drop function public.admin_procedures(int);
drop function public.client_preferences_json(uuid);

-- Data stays in the tables (nothing is deleted), but the API can no longer reach it.
revoke all on table public.availability_slots from anon, authenticated;
revoke all on table public.bookings from anon, authenticated;
revoke all on table public.client_preferences from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Invite-only accounts
-- ---------------------------------------------------------------------------------------------

-- Supabase Auth (sign-up, dashboard "Add user", invite links) connects as supabase_auth_admin.
-- A new account made that way must have been invited with invite_admin() first. Rows written
-- directly in the SQL editor (owner, tests) are not affected.
create function public.signup_allowed(p_email text, p_via name)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_via is distinct from 'supabase_auth_admin'::name
      or exists (select 1 from public.admin_invites i where i.email = lower(btrim(p_email)));
$$;

comment on function public.signup_allowed(text, name) is
  'False for a new Supabase Auth account whose e-mail was not invited with invite_admin().';
revoke all on function public.signup_allowed(text, name) from public, anon, authenticated;

create function public.auth_invite_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.signup_allowed(new.email, session_user) then
    raise exception 'signup_disabled' using errcode = '42501';
  end if;
  return new;
end;
$$;

comment on function public.auth_invite_only() is
  'Blocks accounts created through Supabase Auth unless the e-mail is in admin_invites.';
revoke all on function public.auth_invite_only() from public;

create trigger auth_invite_only
  before insert on auth.users
  for each row execute function public.auth_invite_only();
