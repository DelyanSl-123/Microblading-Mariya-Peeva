-- A page of its own for every procedure (Delyan, 2026-12-09): the procedures page links each
-- procedure to procedure.html?p=<name>, which shows its title, main photo ("cover"), the text of
-- that page ("details") and its photos in a carousel. The admin edits all of it in the price list.
--
-- * cover: one upload path (uploads/<32 hex>) in the public "site-photos" bucket, like the photos.
-- * details: up to 4000 characters, line breaks kept. The short "description" stays on the price
--   page.
-- Both are saved with the price list (admin_save_prices), like the description and the photos.

alter table public.price_items
  add column details text not null default '' check (char_length(details) <= 4000),
  add column cover text check (cover ~ '^uploads/[0-9a-f]{32}$');

comment on column public.price_items.details is
  'Text of the procedure''s own page (procedure.html), line breaks kept.';
comment on column public.price_items.cover is
  'Upload path of the main photo on the procedure''s own page (site-photos bucket).';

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
                                                    'cover', i.cover)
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
--                        "details": "...", "cover": "uploads/<32 hex>"}]}]
-- At most 20 groups of 1–40 rows. A missing category means 'brows', a missing description or
-- photo list means none (older admin pages). At most 12 photos per procedure.
-- details (the text of the procedure's own page, ≤ 4000) and cover (its main photo) are optional.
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
                                      position)
      values (v_group,
              public.content_text(i.value ->> 'name', 1, 160, false),
              public.content_text(i.value ->> 'price', 1, 30, false),
              public.content_text(i.value ->> 'description', 0, 600, true),
              v_photos,
              public.content_text(i.value ->> 'details', 0, 4000, true),
              v_cover,
              i.ordinality);
    end loop;
  end loop;
end;
$$;
