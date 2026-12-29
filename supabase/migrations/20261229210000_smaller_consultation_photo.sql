-- Smaller photos in the database (Delyan, 2026-12-29): send_consultation() accepts a JPEG up to
-- 500 KB instead of 1.5 MB. Everything else in the function is unchanged.
--
-- The table check stays at 1.5 MB on purpose: requests sent before this keep their photo, and a
-- tighter check would refuse to mark them as answered. They are deleted after 60 days.

create or replace function public.send_consultation(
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
  -- 500 KB is 682 668 characters in base64
  if p_photo is null or length(p_photo) > 682668 then
    raise exception 'invalid_photo' using errcode = '22023';
  end if;
  begin
    v_photo := decode(p_photo, 'base64');
  exception when others then
    raise exception 'invalid_photo' using errcode = '22023';
  end;
  if octet_length(v_photo) not between 100 and 512000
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
