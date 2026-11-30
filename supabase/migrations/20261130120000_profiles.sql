-- Stage 1 – accounts: one profile per Supabase Auth user, with a role (client | admin).
--
-- Security model
--   * A profile is created only by the trigger on auth.users (never by the API).
--   * A signed-in user can read and edit ONLY their own name and phone.
--   * The role column cannot be changed through the API at all (column privileges + a guard
--     trigger). An admin is appointed only from the SQL editor with public.set_user_role().
--   * The admin (Maria) can read every profile – needed later for bookings.
--   * anon (not signed in) has no access to profiles.

create type public.user_role as enum ('client', 'admin');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default ''
    constraint profiles_full_name_len check (char_length(full_name) <= 80),
  phone text
    constraint profiles_phone_format check (phone is null or phone ~ '^\+?[0-9 ]{6,20}$'),
  role public.user_role not null default 'client',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'Public profile of each account. Role is changed only with public.set_user_role() (SQL editor).';

alter table public.profiles enable row level security;

-- Explicit privileges instead of the platform defaults (which grant everything to the API roles).
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name, phone) on table public.profiles to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

-- True when the current request belongs to an admin. SECURITY DEFINER so that it can read
-- profiles without being filtered by the RLS policy that itself calls it (no recursion).
create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  );
$$;

comment on function public.is_admin() is 'True when the signed-in user has the admin role.';
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Normalises user supplied text from sign-up metadata: collapses whitespace, trims, cuts to max.
create function public.clean_text(value text, max_len int)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(btrim(regexp_replace(coalesce(value, ''), '\s+', ' ', 'g')), max_len);
$$;

revoke all on function public.clean_text(text, int) from public;

-- ---------------------------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------------------------

create policy "profiles: read own, admin reads all"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

create policy "profiles: update own"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- No INSERT / DELETE policies: profiles are created by the trigger below and removed together
-- with the auth user (ON DELETE CASCADE).

-- ---------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------

-- Creates the profile when someone registers. Only name and phone are taken from the sign-up
-- metadata; anything else in it (e.g. a forged "role") is ignored – every new account is a client.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := public.clean_text(new.raw_user_meta_data ->> 'full_name', 80);
  v_phone text := public.clean_text(new.raw_user_meta_data ->> 'phone', 20);
begin
  if v_phone !~ '^\+?[0-9 ]{6,20}$' then
    v_phone := null;
  end if;
  insert into public.profiles (id, full_name, phone)
  values (new.id, v_name, v_phone);
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keeps updated_at current and blocks role / id changes from the API roles
-- (second line of defence after the column privileges).
create function public.profiles_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.role is distinct from old.role or new.id is distinct from old.id) then
    raise exception 'Role and id cannot be changed through the API'
      using errcode = '42501';
  end if;
  -- Same normalisation as public.clean_text(), inlined: this trigger runs as the API role.
  new.full_name := btrim(regexp_replace(new.full_name, '\s+', ' ', 'g'));
  new.phone := nullif(btrim(regexp_replace(new.phone, '\s+', ' ', 'g')), '');
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.profiles_before_update() from public;

create trigger profiles_before_update
  before update on public.profiles
  for each row execute function public.profiles_before_update();

-- ---------------------------------------------------------------------------------------------
-- Appointing an admin
-- ---------------------------------------------------------------------------------------------

-- Run in Supabase Dashboard → SQL Editor (as postgres), after the person has registered:
--   select public.set_user_role('maria@example.com', 'admin');
-- Not executable through the API (no grant to anon/authenticated).
create function public.set_user_role(p_email text, p_role public.user_role)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
begin
  update public.profiles p
     set role = p_role
    from auth.users u
   where u.id = p.id
     and lower(u.email) = lower(btrim(p_email))
  returning p.* into v_profile;

  if v_profile.id is null then
    raise exception 'No registered user with email %', p_email
      using errcode = 'P0002';
  end if;
  return v_profile;
end;
$$;

comment on function public.set_user_role(text, public.user_role) is
  'Admin-only maintenance: run from the SQL editor to make a registered user admin or client.';
revoke all on function public.set_user_role(text, public.user_role) from public, anon, authenticated;
