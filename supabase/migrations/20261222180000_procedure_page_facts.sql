-- Own title and key facts on a procedure's page (Delyan, 2026-12-22):
-- * page_title: the title inside the page; empty = the procedure's name, which stays on its card
--   and in its address;
-- * price, duration, lasting ("Трайност"): shown in one box with icons; an empty one is left out.
--
-- The columns allow null (= not filled in) on purpose: admin_restore_history() puts back rows
-- saved before these columns existed, and those have no value for them.

alter table public.procedures
  add column page_title text check (char_length(page_title) between 1 and 160),
  add column price text check (char_length(price) between 1 and 30),
  add column duration text check (char_length(duration) between 1 and 60),
  add column lasting text check (char_length(lasting) between 1 and 60);

comment on column public.procedures.page_title is
  'Title inside the procedure''s own page; null = its name.';
comment on column public.procedures.lasting is 'How long the result lasts ("Трайност").';

-- Start with the prices the price list already shows: only for a procedure whose name is the
-- same as a price row's, and only when that name has one price. From then on they are separate.
update public.procedures p
set price = m.price
from (
  select lower(btrim(i.name)) as name, min(i.price) as price
  from public.price_items i
  group by 1
  having count(distinct i.price) = 1
) m
where lower(btrim(p.name)) = m.name;

-- site_content() gets the new fields by a change in place, so whatever else other migrations add
-- to it stays.
do $do$
declare
  v_def text := pg_get_functiondef('public.site_content()'::regprocedure);
  v_old constant text := $x$'blocks', p.blocks)$x$;
  v_new constant text := $x$'blocks', p.blocks,
                                          'pageTitle', coalesce(p.page_title, ''),
                                          'price', coalesce(p.price, ''),
                                          'duration', coalesce(p.duration, ''),
                                          'lasting', coalesce(p.lasting, ''))$x$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'site_content(): the procedures part was not found';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$do$;

-- As before, plus the optional "pageTitle" (≤ 160), "price" (≤ 30), "duration" and "lasting"
-- (≤ 60 each) of every procedure.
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
begin
  perform public.assert_admin();
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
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
    insert into public.procedures (category, name, bold, details, cover, photos, blocks,
                                   page_title, price, duration, lasting, position)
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
            i.ordinality);
  end loop;
end;
$$;
