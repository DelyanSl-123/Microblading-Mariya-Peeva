-- Admin invites: appoint an admin by e-mail, before or after that person registers.
--
--   select public.invite_admin('someone@example.com');   -- run in Supabase → SQL Editor
--
-- * Already registered → the profile becomes admin right away.
-- * Not registered yet → the e-mail is remembered; the account is created as admin on sign-up.
-- The e-mail lives only in the database (never in this public repository) and the table is not
-- reachable through the API (RLS on, no grants, no policies).

create table public.admin_invites (
  email text primary key
    constraint admin_invites_email_format check (email = lower(btrim(email)) and email like '%_@_%'),
  created_at timestamptz not null default now()
);

comment on table public.admin_invites is
  'E-mails that get the admin role on sign-up. Managed only with public.invite_admin().';

alter table public.admin_invites enable row level security;
revoke all on table public.admin_invites from anon, authenticated;

-- New accounts: name and phone from the sign-up metadata, role from admin_invites only
-- (a "role" sent by the browser is still ignored).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := public.clean_text(new.raw_user_meta_data ->> 'full_name', 80);
  v_phone text := public.clean_text(new.raw_user_meta_data ->> 'phone', 20);
  v_role public.user_role := 'client';
begin
  if v_phone !~ '^\+?[0-9 ]{6,20}$' then
    v_phone := null;
  end if;
  if exists (select 1 from public.admin_invites i where i.email = lower(btrim(new.email))) then
    v_role := 'admin';
  end if;
  insert into public.profiles (id, full_name, phone, role)
  values (new.id, v_name, v_phone, v_role);
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

create function public.invite_admin(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_updated int;
begin
  if v_email is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
    raise exception 'Invalid e-mail: %', p_email using errcode = '22023';
  end if;

  insert into public.admin_invites (email) values (v_email) on conflict (email) do nothing;

  update public.profiles p
     set role = 'admin'
    from auth.users u
   where u.id = p.id and lower(u.email) = v_email;
  get diagnostics v_updated = row_count;

  return case when v_updated > 0
    then 'admin now: ' || v_email
    else 'invited: ' || v_email || ' becomes admin on sign-up' end;
end;
$$;

comment on function public.invite_admin(text) is
  'SQL editor only: makes the e-mail admin now (if registered) or on sign-up.';
revoke all on function public.invite_admin(text) from public, anon, authenticated;
