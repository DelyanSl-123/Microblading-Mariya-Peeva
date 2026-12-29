-- The red dot for unread requests also for "Запитвания" (Delyan, 2026-12-30), like the one for
-- "Запазени часове": it shows until the section is opened, on any device. Opened is not the same
-- as answered (handled_at): the count of unanswered requests stays.

alter table public.consultations add column seen_at timestamptz;
comment on column public.consultations.seen_at is
  'Opened by the admin; the dot in the menu is for the others.';

create or replace function public.admin_list_consultations()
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
             'handled', c.handled_at is not null,
             'seen', c.seen_at is not null)
           order by (c.handled_at is not null), c.created_at desc, c.id desc)
    from public.consultations c
    where c.created_at >= now() - interval '60 days'), '[]'::jsonb);
end;
$$;

create function public.admin_mark_consultations_seen(p_ids bigint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.consultations c set seen_at = now()
  where c.id = any (p_ids) and c.seen_at is null;
end;
$$;
comment on function public.admin_mark_consultations_seen(bigint[]) is
  'Admin only: these requests were opened, so the dot in the menu goes away.';
revoke all on function public.admin_mark_consultations_seen(bigint[]) from public;
grant execute on function public.admin_mark_consultations_seen(bigint[]) to authenticated;
