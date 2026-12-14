-- Procedures and prices are separate lists (Delyan, 2026-12-14): the admin can add a procedure
-- that has no row in the price list (it gets a card on "Процедури" and its own page) and a price
-- row that has no procedure page (it is only on "Цени").
--
-- * New table "procedures": name, category (the tab of the procedures page), bold, the text of
--   its own page ("details"), main photo ("cover"), photos and extra text blocks. Saved as a
--   whole with admin_save_procedures(), like the price list.
-- * The price list keeps only what "Цени" shows: group, name, price, description and bold.
-- * Every existing price row becomes a procedure with its photos, page text and blocks, in the
--   same order and tab, so the site looks the same after the migration. A page without its own
--   text used to show the price row's description; that description is copied into the page
--   text so it keeps showing it. The names stay the same, so the addresses
--   procedure.html?p=<name> keep working.

create table public.procedures (
  id bigint generated always as identity primary key,
  category text not null check (category in ('brows', 'lashes', 'removal')),
  name text not null check (char_length(name) between 1 and 160),
  bold boolean not null default false,
  details text not null default '' check (char_length(details) <= 4000),
  cover text check (cover ~ '^uploads/[0-9a-f]{32}$'),
  photos jsonb not null default '[]'::jsonb check (public.is_procedure_photos(photos)),
  blocks jsonb not null default '[]'::jsonb
    check (jsonb_typeof(blocks) = 'array' and jsonb_array_length(blocks) <= 10),
  position int not null
);

comment on table public.procedures is
  'Procedures page (services.html) and their own pages; independent of the price list.';

alter table public.procedures enable row level security;
revoke all on table public.procedures from anon, authenticated;

insert into public.procedures (category, name, bold, details, cover, photos, blocks, position)
select g.category, i.name, i.bold,
       case when i.details <> '' then i.details else i.description end,
       i.cover, i.photos, i.blocks,
       row_number() over (order by g.position, g.id, i.position, i.id)
from public.price_items i
join public.price_groups g on g.id = i.group_id;

alter table public.price_items
  drop column photos,
  drop column details,
  drop column cover,
  drop column blocks;

comment on column public.price_items.bold is 'Show the name in bold on the price page.';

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
                                                    'bold', i.bold)
                                  order by i.position, i.id)
                 from public.price_items i where i.group_id = g.id), '[]'::jsonb))
             order by g.position, g.id)
      from public.price_groups g), '[]'::jsonb),
    'procedures', coalesce((
      select jsonb_agg(jsonb_build_object('name', p.name, 'category', p.category,
                                          'bold', p.bold, 'details', p.details,
                                          'cover', p.cover, 'photos', p.photos,
                                          'blocks', p.blocks)
                       order by p.position, p.id)
      from public.procedures p), '[]'::jsonb),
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
--             "items": [{"name": "...", "price": "...", "description": "...", "bold": true}]}]
-- At most 20 groups of 1–40 rows. A missing category means 'brows', a missing description means
-- none; anything but JSON true means not bold. Other keys (the procedure fields older admin
-- pages still send) are ignored.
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
      insert into public.price_items (group_id, name, price, description, bold, position)
      values (v_group,
              public.content_text(i.value ->> 'name', 1, 160, false),
              public.content_text(i.value ->> 'price', 1, 30, false),
              public.content_text(i.value ->> 'description', 0, 600, true),
              coalesce(i.value -> 'bold' = 'true'::jsonb, false),
              i.ordinality);
    end loop;
  end loop;
end;
$$;

-- p_items: [{"name": "...", "category": "brows", "bold": true, "details": "...",
--            "cover": "uploads/<32 hex>", "photos": ["uploads/<32 hex>", ...],
--            "blocks": [{title?, text, collapse?, accent?}]}]
-- At most 60 procedures. Only name and category are required; details ≤ 4000, ≤ 12 photos,
-- ≤ 10 blocks (see procedure_blocks()); anything but JSON true means not bold.
create function public.admin_save_procedures(p_items jsonb)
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
    insert into public.procedures (category, name, bold, details, cover, photos, blocks, position)
    values (v_category,
            public.content_text(i.value ->> 'name', 1, 160, false),
            coalesce(i.value -> 'bold' = 'true'::jsonb, false),
            public.content_text(i.value ->> 'details', 0, 4000, true),
            v_cover,
            v_photos,
            public.procedure_blocks(i.value -> 'blocks'),
            i.ordinality);
  end loop;
end;
$$;

comment on function public.admin_save_procedures(jsonb) is
  'Admin: replaces the procedures (services page and their own pages) as a whole.';
revoke all on function public.admin_save_procedures(jsonb) from public;
grant execute on function public.admin_save_procedures(jsonb) to authenticated;
