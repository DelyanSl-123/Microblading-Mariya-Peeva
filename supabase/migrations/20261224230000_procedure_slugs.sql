-- Permanent addresses, sections, price links and photo descriptions of the procedures
-- (client's SEO list, 2026-12-24):
-- * procedures.slug: the address of the procedure's page (/<slug>/) or of its section. Its own
--   field, so changing the name never changes the address.
-- * procedures.section_of: slugs of the pages the procedure is shown on as a section (the
--   touch-up on "Микроблейдинг" and "Hairstroke"); null = it has its own page.
-- * procedures.photo_alts: {"uploads/<32 hex>": "description"}; a photo without one gets
--   "<procedure> преди и след – <N>".
-- * price_items.procedure: slug of the procedure the row is the price of. Its name on "Цени"
--   links there and the procedure's page shows this price. No foreign key: both lists are saved
--   as a whole, and a row whose procedure was deleted is simply not a link.
--
-- The columns allow null on purpose: admin_restore_history() puts back rows saved before they
-- existed.

create function public.is_slug(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(p) <= 80
    -- first path parts the site itself uses
    and p not in ('api', 'assets', 'fonts', 'images', 'procedure', 'video');
$$;

-- At most 5 different slugs in a JSON array.
create function public.is_slug_list(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) <> 'array' then false
    else jsonb_array_length(p) <= 5
      and not exists (select 1 from jsonb_array_elements(p) x
                      where jsonb_typeof(x) <> 'string' or not public.is_slug(x #>> '{}'))
  end;
$$;

-- {"uploads/<32 hex>": "text of 1–200 characters"}, at most 13 (12 photos and the main one).
create function public.is_photo_alts(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) <> 'object' then false
    else (select count(*) <= 13
            and coalesce(bool_and(e.key ~ '^uploads/[0-9a-f]{32}$'
                                  and jsonb_typeof(e.value) = 'string'
                                  and char_length(e.value #>> '{}') between 1 and 200), true)
          from jsonb_each(p) e)
  end;
$$;

revoke all on function public.is_slug(text) from public;
revoke all on function public.is_slug_list(jsonb) from public;
revoke all on function public.is_photo_alts(jsonb) from public;

alter table public.procedures
  add column slug text unique check (public.is_slug(slug)),
  add column section_of jsonb check (public.is_slug_list(section_of)),
  add column photo_alts jsonb check (public.is_photo_alts(photo_alts));
alter table public.price_items
  add column procedure text check (public.is_slug(procedure));

comment on column public.procedures.slug is
  'Permanent address (/<slug>/ or the anchor of its section); does not follow the name.';
comment on column public.procedures.section_of is
  'Slugs of the pages it is a section of; null = its own page.';
comment on column public.price_items.procedure is
  'Slug of the procedure this is the price of; null = the name is not a link.';

-- ------------------------------------------------------------------ the procedures of the studio

-- Which of the studio's procedures a name (of a procedure or a price row) is; null = another one.
-- Without the first letter of "микроблейдинг": one row has it in Latin.
create function pg_temp.seo_slug(p_name text, p_category text) returns text
language sql immutable as $$
  select case p_category
    when 'brows' then case
      when n ~ 'hairstroke|микропигмент' then 'hairstroke'
      when n ~ 'ретуш' then 'retush'
      when n ~ 'годишна.*нови' then 'poddrazhka-novi-klienti'
      when n ~ 'годишна' then 'poddrazhka'
      when n ~ 'оформяне' then 'oformyane-na-vezhdi'
      when n ~ 'шейдинг' then null
      when n ~ 'икроблейдинг' then 'mikrobleyding'
    end
    when 'lashes' then case
      when n ~ 'ламиниране' then 'laminirane-na-migli'
      when n ~ '(кератин|filler).*боядисване' then 'lash-filler-boyadisvane'
      when n ~ 'кератин|filler' then 'lash-filler'
    end
    when 'removal' then case
      when n ~ 'sos' then 'sos-premahvane'
      when n ~ 'от 10 до 20' then 'tatuirovka-10-20-sm'
      when n ~ 'до 10' then 'tatuirovka-do-10-sm'
      when n ~ 'вежди.*устни' then 'premahvane-na-permanenten-grim'
    end
  end
  from (select lower(p_name) as n) x;
$$;

create function pg_temp.seo_sections(p_slug text) returns jsonb
language sql immutable as $$
  select case
    when p_slug in ('retush', 'poddrazhka', 'poddrazhka-novi-klienti', 'oformyane-na-vezhdi')
      then '["mikrobleyding", "hairstroke"]'::jsonb
    when p_slug in ('lash-filler', 'lash-filler-boyadisvane')
      then '["laminirane-na-migli"]'::jsonb
    when p_slug in ('sos-premahvane', 'tatuirovka-10-20-sm', 'tatuirovka-do-10-sm')
      then '["premahvane-na-permanenten-grim"]'::jsonb
  end;
$$;

create function pg_temp.seo_title(p_slug text) returns text
language sql immutable as $$
  select case p_slug
    when 'mikrobleyding' then 'Микроблейдинг на вежди в София'
    when 'hairstroke' then 'Hairstroke вежди в София'
    when 'laminirane-na-migli' then 'Ламиниране и боядисване на мигли в София'
    when 'premahvane-na-permanenten-grim' then 'Безлазерно премахване на перманентен грим в София'
  end;
$$;

-- When two procedures match the same one, the first keeps the slug; the other gets an address
-- from its name on the site and keeps it from the next save.
update public.procedures p
set slug = m.slug,
    section_of = pg_temp.seo_sections(m.slug),
    page_title = coalesce(pg_temp.seo_title(m.slug), p.page_title)
from (
  select distinct on (s.slug) s.id, s.slug
  from (select x.id, x.position, pg_temp.seo_slug(x.name, x.category) as slug
        from public.procedures x) s
  where s.slug is not null
  order by s.slug, s.position, s.id
) m
where p.id = m.id;

-- "Оформяне на вежди" stays without a link (client).
update public.price_items i
set procedure = pg_temp.seo_slug(i.name, g.category)
from public.price_groups g
where g.id = i.group_id
  and pg_temp.seo_slug(i.name, g.category) <> 'oformyane-na-vezhdi'
  and exists (select 1 from public.procedures p
              where p.slug = pg_temp.seo_slug(i.name, g.category));

-- The states in "История на промените" get the same, so putting one back keeps the addresses
-- and the links. A state that already has a slug twice would not fit the unique column, so only
-- the first of each is filled in.
update public.content_history h
set snapshot = jsonb_set(h.snapshot, '{procedures}', (
  select coalesce(jsonb_agg(
           t.r || case when t.slug is null or t.n > 1 then '{}'::jsonb
                  else jsonb_build_object('slug', t.slug,
                                          'section_of', pg_temp.seo_sections(t.slug)) end
           order by t.ordinality), '[]'::jsonb)
  from (select s.*, row_number() over (partition by s.slug order by s.ordinality) as n
        from (select e.value as r, e.ordinality,
                     pg_temp.seo_slug(e.value ->> 'name', e.value ->> 'category') as slug
              from jsonb_array_elements(h.snapshot -> 'procedures') with ordinality e) s) t))
where h.section = 'procedures' and jsonb_typeof(h.snapshot -> 'procedures') = 'array';

update public.content_history h
set snapshot = jsonb_set(h.snapshot, '{price_items}', (
  select coalesce(jsonb_agg(
           s.r || case when s.slug is null or s.slug = 'oformyane-na-vezhdi' then '{}'::jsonb
                  else jsonb_build_object('procedure', s.slug) end
           order by s.ordinality), '[]'::jsonb)
  from (select e.value as r, e.ordinality,
               pg_temp.seo_slug(e.value ->> 'name', (
                 select g ->> 'category' from jsonb_array_elements(h.snapshot -> 'price_groups') g
                 where g -> 'id' = e.value -> 'group_id')) as slug
        from jsonb_array_elements(h.snapshot -> 'price_items') with ordinality e) s))
where h.section = 'prices' and jsonb_typeof(h.snapshot -> 'price_items') = 'array'
  and jsonb_typeof(h.snapshot -> 'price_groups') = 'array';

drop function pg_temp.seo_slug(text, text);
drop function pg_temp.seo_sections(text);
drop function pg_temp.seo_title(text);

-- ------------------------------------------------------------------ reading and saving

-- By a change in place, so whatever else other migrations add to site_content() stays.
do $do$
declare
  v_def text := pg_get_functiondef('public.site_content()'::regprocedure);
  v_old text;
  v_new text;
begin
  foreach v_old in array array[$x$'blocks', p.blocks,$x$, $x$'bold', i.bold)$x$] loop
    if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
      raise exception 'site_content(): % was not found once', v_old;
    end if;
    v_new := case when v_old like '%p.blocks%' then
      $x$'blocks', p.blocks,
                                          'slug', coalesce(p.slug, ''),
                                          'sectionOf', coalesce(p.section_of, '[]'::jsonb),
                                          'photoAlts', coalesce(p.photo_alts, '{}'::jsonb),$x$
    else
      $x$'bold', i.bold,
                                                    'procedure', coalesce(i.procedure, ''))$x$
    end;
    v_def := replace(v_def, v_old, v_new);
  end loop;
  execute v_def;
end;
$do$;

-- As before, plus the optional "procedure" (slug) of every row. An admin page opened before this
-- change does not send it: then a row with the same name keeps its link.
create or replace function public.admin_save_prices(p_groups jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g record;
  i record;
  v_group bigint;
  v_category text;
  v_procedure text;
  v_links jsonb;
begin
  perform public.assert_admin();
  if p_groups is null or jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) > 20 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(x.name, x.procedure), '{}'::jsonb) into v_links
  from public.price_items x where x.procedure is not null;
  delete from public.price_groups where true;
  for g in select value, ordinality from jsonb_array_elements(p_groups) with ordinality loop
    if jsonb_typeof(g.value) <> 'object' or jsonb_typeof(g.value -> 'items') <> 'array'
       or jsonb_array_length(g.value -> 'items') not between 1 and 40 then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_category := coalesce(g.value ->> 'category', 'brows');
    if v_category not in ('brows', 'lashes', 'removal') then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    insert into public.price_groups (title, category, position)
    values (public.content_text(g.value ->> 'title', 1, 80, false), v_category, g.ordinality)
    returning id into v_group;
    for i in select value, ordinality from jsonb_array_elements(g.value -> 'items') with ordinality loop
      if jsonb_typeof(i.value) <> 'object' then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      v_procedure := nullif(
        case when i.value ? 'procedure' then i.value ->> 'procedure'
             else v_links ->> public.content_text(i.value ->> 'name', 1, 160, false) end, '');
      if v_procedure is not null and not public.is_slug(v_procedure) then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      insert into public.price_items (group_id, name, price, description, bold, procedure, position)
      values (v_group,
              public.content_text(i.value ->> 'name', 1, 160, false),
              public.content_text(i.value ->> 'price', 1, 30, false),
              public.content_text(i.value ->> 'description', 0, 600, true),
              coalesce(i.value -> 'bold' = 'true'::jsonb, false),
              v_procedure,
              i.ordinality);
    end loop;
  end loop;
end;
$$;

-- As before, plus "slug", "sectionOf" (slugs of other procedures' pages) and "photoAlts" of every
-- procedure. An admin page opened before this change does not send "slug": then a procedure with
-- the same name keeps all three.
create or replace function public.admin_save_procedures(p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  i record;
  v_category text;
  v_photos jsonb;
  v_cover text;
  v_kept jsonb;
  v_seo jsonb;
  v_slug text;
  v_sections jsonb;
  v_alts jsonb;
begin
  perform public.assert_admin();
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(x.name, jsonb_build_object(
           'slug', x.slug, 'sectionOf', x.section_of, 'photoAlts', x.photo_alts)), '{}'::jsonb)
  into v_kept
  from public.procedures x where x.slug is not null;
  delete from public.procedures where true;
  for i in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if jsonb_typeof(i.value) <> 'object' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_category := i.value ->> 'category';
    if v_category is null or v_category not in ('brows', 'lashes', 'removal') then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_photos := coalesce(i.value -> 'photos', '[]'::jsonb);
    if not public.is_procedure_photos(v_photos) then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_cover := nullif(i.value ->> 'cover', '');
    if v_cover is not null and v_cover !~ '^uploads/[0-9a-f]{32}$' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_seo := case when i.value ? 'slug' then i.value
                  else coalesce(v_kept -> public.content_text(i.value ->> 'name', 1, 160, false),
                                '{}'::jsonb) end;
    v_slug := nullif(v_seo ->> 'slug', '');
    v_sections := nullif(coalesce(nullif(v_seo -> 'sectionOf', 'null'::jsonb), '[]'::jsonb),
                         '[]'::jsonb);
    v_alts := nullif(coalesce(nullif(v_seo -> 'photoAlts', 'null'::jsonb), '{}'::jsonb),
                     '{}'::jsonb);
    if not coalesce(public.is_slug(v_slug), true)
       or not coalesce(public.is_slug_list(v_sections), true)
       or not coalesce(public.is_photo_alts(v_alts), true)
       or exists (select 1 from public.procedures x where x.slug = v_slug) then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    insert into public.procedures (category, name, bold, details, cover, photos, blocks,
                                   page_title, price, duration, lasting,
                                   slug, section_of, photo_alts, position)
    values (v_category,
            public.content_text(i.value ->> 'name', 1, 160, false),
            coalesce(i.value -> 'bold' = 'true'::jsonb, false),
            public.content_text(i.value ->> 'details', 0, 4000, true),
            v_cover,
            v_photos,
            public.procedure_blocks(i.value -> 'blocks'),
            nullif(public.content_text(i.value ->> 'pageTitle', 0, 160, false), ''),
            nullif(public.content_text(i.value ->> 'price', 0, 30, false), ''),
            nullif(public.content_text(i.value ->> 'duration', 0, 60, false), ''),
            nullif(public.content_text(i.value ->> 'lasting', 0, 60, false), ''),
            v_slug,
            v_sections,
            v_alts,
            i.ordinality);
  end loop;
end;
$$;
