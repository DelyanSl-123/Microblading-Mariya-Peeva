-- The booking form also asks which procedure the hour is for (Delyan, 2026-12-31). Optional: an
-- empty text means the client has not decided yet. The name is copied, so a later change in the
-- list of procedures does not touch hours that are already booked.

alter table public.appointments
  add column procedure_name text not null default '' check (char_length(procedure_name) <= 160);

-- A new parameter makes a new function, so the old one goes. A page opened before this change
-- sends no procedure and still works.
drop function public.book_appointment(date, int, text, text, text, text);

-- Errors: as before, and invalid_procedure when the procedure is not on the site (any more).
create function public.book_appointment(
  p_day date,
  p_hour int,
  p_name text,
  p_phone text,
  p_email text,
  p_website text default '',
  p_procedure text default ''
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
  v_procedure text := btrim(coalesce(p_procedure, ''));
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
  -- Only a procedure of the site: the text ends up in the e-mail to the client.
  if v_procedure <> ''
     and not exists (select 1 from public.procedures p where btrim(p.name) = v_procedure) then
    raise exception 'invalid_procedure' using errcode = '22023';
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

  insert into public.appointments (day, hour, full_name, phone, email, procedure_name, sender_hash)
  values (p_day, p_hour, v_name, v_phone, v_email, v_procedure, v_hash);
end;
$$;
comment on function public.book_appointment(date, int, text, text, text, text, text) is
  'Public form "Запази час": takes a free hour until the admin confirms or refuses it.';
revoke all on function public.book_appointment(date, int, text, text, text, text, text) from public;
grant execute on function public.book_appointment(date, int, text, text, text, text, text)
  to anon, authenticated;

create or replace function public.admin_list_appointments()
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
             'procedure', a.procedure_name,
             'status', a.status,
             'seen', a.seen_at is not null,
             'notified', a.notified_status is not distinct from a.status)
           order by a.day, a.hour, a.created_at)
    from public.appointments a
    where a.day >= (now() at time zone 'Europe/Sofia')::date - 30), '[]'::jsonb);
end;
$$;
