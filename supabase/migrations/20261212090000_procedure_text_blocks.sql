-- Extra text blocks on a procedure's own page (Delyan, 2026-12-12): in the admin "Процедури" tab a
-- "+" next to "Текст на страницата" adds a block of text. Each block has two checkboxes:
--   collapse – visitors see it as an open/close item that looks like the FAQ (its title is the
--              line they click, so a collapsible block needs a title);
--   accent   – the block sits on the plum background of the booking calendar.
-- Saved with the price list (admin_save_prices), like the page text and the photos.

-- Checks and cleans the blocks of one procedure: at most 10 objects
-- {"title": "≤ 200, needed when collapse", "text": "1–4000", "collapse": true, "accent": true}.
-- A missing list means none (older admin pages); only JSON true turns a checkbox on; flags that
-- are off are left out of the stored object.
create function public.procedure_blocks(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  b record;
  v_out jsonb := '[]'::jsonb;
  v_block jsonb;
  v_collapse boolean;
  v_title text;
begin
  if p is null or p = 'null'::jsonb then
    return v_out;
  end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 10 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for b in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(b.value) <> 'object' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_collapse := coalesce(b.value -> 'collapse' = 'true'::jsonb, false);
    v_title := public.content_text(b.value ->> 'title', case when v_collapse then 1 else 0 end, 200, false);
    v_block := jsonb_build_object('text', public.content_text(b.value ->> 'text', 1, 4000, true));
    if v_title <> '' then
      v_block := v_block || jsonb_build_object('title', v_title);
    end if;
    if v_collapse then
      v_block := v_block || '{"collapse": true}'::jsonb;
    end if;
    if coalesce(b.value -> 'accent' = 'true'::jsonb, false) then
      v_block := v_block || '{"accent": true}'::jsonb;
    end if;
    v_out := v_out || jsonb_build_array(v_block);
  end loop;
  return v_out;
end;
$$;
comment on function public.procedure_blocks(jsonb) is
  'Cleans the extra text blocks of a procedure page (≤ 10 {title, text, collapse, accent}).';
revoke all on function public.procedure_blocks(jsonb) from public;

alter table public.price_items
  add column blocks jsonb not null default '[]'::jsonb
  check (jsonb_typeof(blocks) = 'array' and jsonb_array_length(blocks) <= 10);

comment on column public.price_items.blocks is
  'Extra text blocks of the procedure''s own page: [{title?, text, collapse?, accent?}].';

create or replace function public.site_content()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'hero', coalesce((
      select jsonb_build_object('line1', h.hero_line1, 'line2', h.hero_line2,
                                'ctaMain', h.hero_cta_main, 'ctaAlt', h.hero_cta_alt,
                                'yearsLabel', h.hero_years_label)
      from public.home_content h where h.id = 1), '{}'::jsonb),
    'heroLayout', coalesce((
      select jsonb_build_object('blocks', to_jsonb(h.hero_blocks), 'facts', to_jsonb(h.hero_facts))
      from public.home_content h where h.id = 1), '{}'::jsonb),
    'sections', to_jsonb(coalesce(
      (select h.section_order from public.home_content h where h.id = 1),
      public.home_section_keys())),
    'titles', coalesce(
      (select h.section_titles from public.home_content h where h.id = 1), '{}'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('author', r.author, 'rating', r.rating,
                                          'date', to_char(r.review_date, 'YYYY-MM-DD'),
                                          'text', r.text)
                       order by r.review_date desc, r.id)
      from public.site_reviews r), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'alt', p.alt)
                       order by p.position, p.id)
      from public.site_photos p), '[]'::jsonb),
    'prices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'title', g.title,
               'category', g.category,
               'items', coalesce((
                 select jsonb_agg(jsonb_build_object('name', i.name, 'price', i.price,
                                                    'description', i.description,
                                                    'photos', i.photos,
                                                    'details', i.details,
                                                    'cover', i.cover,
                                                    'bold', i.bold,
                                                    'blocks', i.blocks)
                                  order by i.position, i.id)
                 from public.price_items i where i.group_id = g.id), '[]'::jsonb))
             order by g.position, g.id)
      from public.price_groups g), '[]'::jsonb),
    'about', jsonb_build_object(
      'quote', coalesce((select a.quote from public.about_content a where a.id = 1), ''),
      'intro', coalesce((select a.intro from public.about_content a where a.id = 1), ''),
      'points', coalesce((
        select jsonb_agg(jsonb_build_object('title', b.title, 'text', b.text)
                         order by b.position, b.id)
        from public.about_points b), '[]'::jsonb)),
    'faq', coalesce((
      select jsonb_agg(jsonb_build_object('question', f.question, 'answer', f.answer)
                       order by f.position, f.id)
      from public.faq_items f), '[]'::jsonb)
  );
$$;

-- p_groups: [{"title": "...", "category": "brows",
--             "items": [{"name": "...", "price": "...", "description": "...",
--                        "photos": ["uploads/<32 hex>", ...],
--                        "details": "...", "cover": "uploads/<32 hex>", "bold": true}]}]
-- At most 20 groups of 1–40 rows. A missing category means 'brows', a missing description or
-- photo list means none (older admin pages). At most 12 photos per procedure.
-- details (the text of the procedure's own page, ≤ 4000) and cover (its main photo) are optional.
-- bold (name shown in bold) is optional: anything but JSON true means not bold.
-- blocks (extra texts of the procedure's page, ≤ 10) are optional, see procedure_blocks().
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
  v_photos jsonb;
  v_cover text;
begin
  perform public.assert_admin();
  if p_groups is null or jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) > 20 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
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
      v_photos := coalesce(i.value -> 'photos', '[]'::jsonb);
      if not public.is_procedure_photos(v_photos) then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      v_cover := nullif(i.value ->> 'cover', '');
      if v_cover is not null and v_cover !~ '^uploads/[0-9a-f]{32}$' then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      insert into public.price_items (group_id, name, price, description, photos, details, cover,
                                      bold, blocks, position)
      values (v_group,
              public.content_text(i.value ->> 'name', 1, 160, false),
              public.content_text(i.value ->> 'price', 1, 30, false),
              public.content_text(i.value ->> 'description', 0, 600, true),
              v_photos,
              public.content_text(i.value ->> 'details', 0, 4000, true),
              v_cover,
              coalesce(i.value -> 'bold' = 'true'::jsonb, false),
              public.procedure_blocks(i.value -> 'blocks'),
              i.ordinality);
    end loop;
  end loop;
end;
$$;
