-- History of every change to the site content, with undo (Delyan, 2026-12-16).
--
-- Maria found the page of a procedure empty and nobody could say who changed it or when: the
-- admin saves each section as a whole and the free plan keeps logs for one day only. Now the
-- database keeps, for every change, the state of that section just BEFORE it, who made it and
-- when, and the admin can put any of those states back.
--
-- * content_history: one row per changed section per call (section, time, user, e-mail,
--   snapshot of the section's rows as they were before the change).
-- * A statement-level BEFORE trigger on every content table writes the row on the first change
--   in a call (same transaction and statement start), so a whole-replace save ("delete … where true" + inserts) is one entry
--   whose snapshot is the state before the save. It also catches changes made outside the
--   admin (SQL editor, migrations): then the user is empty.
-- * admin_list_history(): newest first, saves that changed nothing are left out.
-- * admin_history_entry(id): the state before and after that change, so the page can show what
--   was changed.
-- * admin_restore_history(id): puts the section back as it was before that change. The restore
--   is a change too, so it is in the history and can itself be undone.
-- * Only the newest 100 entries of each section are kept.
-- Photos are no longer deleted from Storage when they are removed (admin page), so an old
-- state still has its photos when it is put back.

create table public.content_history (
  id bigint generated always as identity primary key,
  section text not null check (section in
    ('home', 'photos', 'reviews', 'prices', 'procedures', 'about', 'faq', 'work_days')),
  changed_at timestamptz not null default statement_timestamp(),
  changed_by uuid,
  changed_by_email text,
  tx bigint not null default txid_current(),
  snapshot jsonb not null,
  -- one entry per section per call: a save is one statement that changes several tables
  unique (section, tx, changed_at)
);

comment on table public.content_history is
  'State of a site section just before each change: who, when, what. See admin_restore_history().';

create index content_history_section_id on public.content_history (section, id desc);

alter table public.content_history enable row level security;
revoke all on table public.content_history from anon, authenticated;

-- The rows of a section as one JSON object: {"<table>": [<row>, …], …}.
create function public.content_section_snapshot(p_section text)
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
                             from public.work_days t), '[]'::jsonb))
  end;
$$;

revoke all on function public.content_section_snapshot(text) from public;

-- A snapshot without the row ids: a whole-replace save gives every row a new id, so two states
-- are "the same" when they are equal without them.
create function public.content_snapshot_without_ids(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(t.key, (
           select coalesce(jsonb_agg(r.value - 'id' - 'group_id' - 'created_at' order by r.ordinality),
                           '[]'::jsonb)
           from jsonb_array_elements(t.value) with ordinality r)), '{}'::jsonb)
  from jsonb_each(p) t;
$$;

revoke all on function public.content_snapshot_without_ids(jsonb) from public;

create function public.record_content_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_section text := tg_argv[0];
  v_user uuid := (select auth.uid());
  v_new bigint;
begin
  insert into public.content_history (section, changed_by, changed_by_email, snapshot)
  values (v_section, v_user,
          (select u.email from auth.users u where u.id = v_user),
          public.content_section_snapshot(v_section))
  on conflict (section, tx, changed_at) do nothing
  returning id into v_new;
  if v_new is not null then
    delete from public.content_history h
    where h.section = v_section
      and h.id < (select min(k.id) from (
                    select x.id from public.content_history x
                    where x.section = v_section order by x.id desc limit 100) k);
  end if;
  return null;
end;
$$;

revoke all on function public.record_content_history() from public;

create trigger content_history before insert or update or delete or truncate
  on public.home_content for each statement execute function public.record_content_history('home');
create trigger content_history before insert or update or delete or truncate
  on public.site_photos for each statement execute function public.record_content_history('photos');
create trigger content_history before insert or update or delete or truncate
  on public.site_reviews for each statement execute function public.record_content_history('reviews');
create trigger content_history before insert or update or delete or truncate
  on public.price_groups for each statement execute function public.record_content_history('prices');
create trigger content_history before insert or update or delete or truncate
  on public.price_items for each statement execute function public.record_content_history('prices');
create trigger content_history before insert or update or delete or truncate
  on public.procedures for each statement execute function public.record_content_history('procedures');
create trigger content_history before insert or update or delete or truncate
  on public.about_content for each statement execute function public.record_content_history('about');
create trigger content_history before insert or update or delete or truncate
  on public.about_points for each statement execute function public.record_content_history('about');
create trigger content_history before insert or update or delete or truncate
  on public.faq_items for each statement execute function public.record_content_history('faq');
create trigger content_history before insert or update or delete or truncate
  on public.work_days for each statement execute function public.record_content_history('work_days');

-- Newest first: [{"id", "section", "changedAt", "by"}]. p_section null = every section;
-- p_before: only entries older than that id (the next page). At most 50 per call. A save that
-- changed nothing (the state after it equals the state before, ids aside) is left out.
create function public.admin_list_history(p_section text default null, p_before bigint default null,
                                          p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'section', e.section,
                                        'changedAt', e.changed_at, 'by', e.changed_by_email)
                     order by e.id desc)
    from (
      select h.id, h.section, h.changed_at, h.changed_by_email
      from (
        select x.*, lead(x.snapshot) over (partition by x.section order by x.id) as after
        from public.content_history x
        where p_section is null or x.section = p_section
      ) h
      where (p_before is null or h.id < p_before)
        and public.content_snapshot_without_ids(h.snapshot) is distinct from
            public.content_snapshot_without_ids(
              coalesce(h.after, public.content_section_snapshot(h.section)))
      order by h.id desc
      limit p_limit
    ) e), '[]'::jsonb);
end;
$$;

-- {"id", "section", "changedAt", "by", "before": <snapshot>, "after": <snapshot>}: "after" is the
-- state saved by that change, i.e. the next entry's snapshot or, for the newest, today's state.
create function public.admin_history_entry(p_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  h public.content_history;
  v_after jsonb;
begin
  perform public.assert_admin();
  select * into h from public.content_history where id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select n.snapshot into v_after from public.content_history n
  where n.section = h.section and n.id > h.id order by n.id limit 1;
  return jsonb_build_object('id', h.id, 'section', h.section, 'changedAt', h.changed_at,
                            'by', h.changed_by_email, 'before', h.snapshot,
                            'after', coalesce(v_after, public.content_section_snapshot(h.section)));
end;
$$;

-- Puts a section back as it was before change p_id (the rows with their old ids).
create function public.admin_restore_history(p_id bigint)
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
      delete from public.work_days where true;
      insert into public.work_days
        select * from jsonb_populate_recordset(null::public.work_days, s -> 'work_days');
  end case;
  return h.section;
end;
$$;

comment on function public.admin_restore_history(bigint) is
  'Admin: puts a section of the site back as it was before the given change (undoable).';

revoke all on function public.admin_list_history(text, bigint, int) from public;
revoke all on function public.admin_history_entry(bigint) from public;
revoke all on function public.admin_restore_history(bigint) from public;
grant execute on function public.admin_list_history(text, bigint, int) to authenticated;
grant execute on function public.admin_history_entry(bigint) to authenticated;
grant execute on function public.admin_restore_history(bigint) to authenticated;
