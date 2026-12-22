-- Free consultation by photo (Delyan, 2026-12-22).
--
-- A visitor sends one photo and a phone number (optionally a short message) from
-- consultation.html; Maria sees them in the admin page and answers on Viber the same day.
--
-- * public.consultations: RLS on, no API privileges. The photo lives in the row, not in Storage:
--   phone and photo are saved together or not at all, a visitor needs no upload permission, and
--   the photo can never be opened by a link. Only the admin functions below return it.
-- * send_consultation(): the only thing a visitor may call. It checks everything again (JPEG up
--   to 1.5 MB, a real phone number, message length) and limits how much can be sent.
-- * Personal data is deleted 60 days after it was sent: on every new request and by the daily
--   keepalive() ping (.github/workflows/supabase-keepalive.yml).

create table public.consultations (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  message text not null default '' check (char_length(message) <= 500),
  -- name of the procedure whose page the visitor came from
  procedure_name text not null default '' check (char_length(procedure_name) <= 120),
  photo bytea not null check (octet_length(photo) between 100 and 1572864),
  handled_at timestamptz,
  -- hashed address, only for the hourly limit; cleared after a day
  sender_hash text
);

comment on table public.consultations is
  'Requests for a free consultation: phone + photo. Written by send_consultation(), read by the admin_* functions only; deleted after 60 days.';

create index consultations_created_at on public.consultations (created_at desc);

alter table public.consultations enable row level security;
revoke all on table public.consultations from anon, authenticated;

create function public.prune_consultations()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.consultations where created_at < now() - interval '60 days';
  update public.consultations set sender_hash = null
  where sender_hash is not null and created_at < now() - interval '1 day';
$$;

comment on function public.prune_consultations() is
  'Deletes consultation requests older than 60 days and the sender hashes older than a day.';
revoke all on function public.prune_consultations() from public;

-- "0888 123 456", "00359 888…" and "+359 (888) 123-456" → "+359888123456"; null when it is not
-- a phone number. The country code is needed to open the chat in Viber.
create function public.normalize_phone(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when n ~ '^\+[1-9][0-9]{7,14}$' then n end
  from (
    select case
      when d ~ '^00' then '+' || substr(d, 3)
      when d ~ '^0[1-9][0-9]{7,8}$' then '+359' || substr(d, 2)
      else d
    end as n
    from (select regexp_replace(coalesce(p_phone, ''), '[\s().\-/]', '', 'g') as d) a
  ) b;
$$;

revoke all on function public.normalize_phone(text) from public;

-- Errors (the page shows a text for each): invalid_phone, invalid_photo, invalid_message,
-- too_many_requests (5 an hour from one address, 3 a day for one number) and
-- consultations_full (40 a day or 150 MB of photos in total, so the free database never fills up).
create function public.send_consultation(
  p_phone text,
  p_photo text,
  p_message text default '',
  p_procedure text default '',
  p_website text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := public.normalize_phone(p_phone);
  v_message text := btrim(coalesce(p_message, ''));
  v_photo bytea;
  v_ip text;
  v_hash text;
begin
  -- Hidden field only bots fill in: answer as if it was sent.
  if coalesce(p_website, '') <> '' then
    return;
  end if;
  if v_phone is null then
    raise exception 'invalid_phone' using errcode = '22023';
  end if;
  if char_length(v_message) > 500 then
    raise exception 'invalid_message' using errcode = '22023';
  end if;
  -- 1.5 MB is 2 097 152 characters in base64
  if p_photo is null or length(p_photo) > 2097152 then
    raise exception 'invalid_photo' using errcode = '22023';
  end if;
  begin
    v_photo := decode(p_photo, 'base64');
  exception when others then
    raise exception 'invalid_photo' using errcode = '22023';
  end;
  if octet_length(v_photo) not between 100 and 1572864
     or substring(v_photo from 1 for 3) <> '\xffd8ff'::bytea then
    raise exception 'invalid_photo' using errcode = '22023';
  end if;

  -- Cloudflare in front of Supabase sets cf-connecting-ip itself; a visitor cannot fake it.
  begin
    v_ip := nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip';
  exception when others then
    v_ip := null;
  end;
  if v_ip is not null then
    v_hash := encode(sha256(convert_to('consultation:' || v_ip, 'UTF8')), 'hex');
  end if;

  -- One at a time, so parallel requests cannot slip past the limits.
  perform pg_advisory_xact_lock(hashtext('public.consultations'));
  perform public.prune_consultations();
  if (select count(*) from public.consultations c
      where c.sender_hash = v_hash and c.created_at > now() - interval '1 hour') >= 5
     or (select count(*) from public.consultations c
         where c.phone = v_phone and c.created_at > now() - interval '1 day') >= 3 then
    raise exception 'too_many_requests' using errcode = 'P0001';
  end if;
  if (select count(*) from public.consultations c
      where c.created_at > now() - interval '1 day') >= 40
     or (select coalesce(sum(octet_length(c.photo)), 0) from public.consultations c)
        + octet_length(v_photo) > 157286400 then
    raise exception 'consultations_full' using errcode = 'P0001';
  end if;

  insert into public.consultations (phone, message, procedure_name, photo, sender_hash)
  values (v_phone, v_message, left(btrim(coalesce(p_procedure, '')), 120), v_photo, v_hash);
end;
$$;

comment on function public.send_consultation(text, text, text, text, text) is
  'Public form "Безплатна консултация": saves a phone number and a JPEG (base64) for the admin.';
revoke all on function public.send_consultation(text, text, text, text, text) from public;
grant execute on function public.send_consultation(text, text, text, text, text)
  to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------------------------

-- New ones first, then the answered ones; without the photos (they load one by one).
create function public.admin_list_consultations()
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
             'id', c.id,
             'createdAt', c.created_at,
             'phone', c.phone,
             'message', c.message,
             'procedure', c.procedure_name,
             'handled', c.handled_at is not null)
           order by (c.handled_at is not null), c.created_at desc, c.id desc)
    from public.consultations c
    where c.created_at >= now() - interval '60 days'), '[]'::jsonb);
end;
$$;

comment on function public.admin_list_consultations() is
  'Admin only: consultation requests of the last 60 days, unanswered first, without photos.';
revoke all on function public.admin_list_consultations() from public;
grant execute on function public.admin_list_consultations() to authenticated;

create function public.admin_consultation_photo(p_id bigint)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_photo bytea;
begin
  perform public.assert_admin();
  select c.photo into v_photo from public.consultations c where c.id = p_id;
  if v_photo is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return translate(encode(v_photo, 'base64'), E'\n', '');
end;
$$;

comment on function public.admin_consultation_photo(bigint) is
  'Admin only: the JPEG of one consultation request as base64.';
revoke all on function public.admin_consultation_photo(bigint) from public;
grant execute on function public.admin_consultation_photo(bigint) to authenticated;

create function public.admin_set_consultation_handled(p_id bigint, p_handled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.consultations c
  set handled_at = case when p_handled then coalesce(c.handled_at, now()) end
  where c.id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.admin_set_consultation_handled(bigint, boolean) is
  'Admin only: marks a consultation request as answered (true) or new again (false).';
revoke all on function public.admin_set_consultation_handled(bigint, boolean) from public;
grant execute on function public.admin_set_consultation_handled(bigint, boolean) to authenticated;

create function public.admin_delete_consultation(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  delete from public.consultations c where c.id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.admin_delete_consultation(bigint) is
  'Admin only: deletes a consultation request with its photo for good.';
revoke all on function public.admin_delete_consultation(bigint) from public;
grant execute on function public.admin_delete_consultation(bigint) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- The daily ping also deletes what is older than 60 days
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
  return now();
end;
$$;

comment on function public.keepalive() is
  'Health/keep-alive probe for the daily GitHub Actions ping. Deletes expired consultation requests and returns the server time.';
revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
