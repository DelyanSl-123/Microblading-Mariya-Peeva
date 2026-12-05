-- Arrange mode on the home page (Delyan, 2026-12-05): the signed-in admin drags the parts of
-- the first section (slogan, buttons, the award and the years) and the sections of the page into
-- a new order, right on the page.
--
-- * The hero has three blocks (slogan, buttons, facts) and the facts row has two items (award,
--   years). Blocks move among blocks and the two facts swap, so the layout stays the designed,
--   responsive one on every screen (no free x/y positions that would break on phones).
-- * public.site_content() also returns "heroLayout": {"blocks": [...], "facts": [...]}.
-- * admin_save_layout() saves the section order and the hero layout together; the section
--   titles are left as they are.

create function public.is_permutation(p_value text[], p_keys text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_value is not null
     and cardinality(p_value) = cardinality(p_keys)
     and p_value @> p_keys
     and (select count(distinct k) from unnest(p_value) k) = cardinality(p_value);
$$;
comment on function public.is_permutation(text[], text[]) is
  'True when the array holds every key exactly once.';
revoke all on function public.is_permutation(text[], text[]) from public;

alter table public.home_content
  add column hero_blocks text[] not null default array['slogan', 'actions', 'facts']
    check (public.is_permutation(hero_blocks, array['slogan', 'actions', 'facts'])),
  add column hero_facts text[] not null default array['award', 'years']
    check (public.is_permutation(hero_facts, array['award', 'years']));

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
               'items', coalesce((
                 select jsonb_agg(jsonb_build_object('name', i.name, 'price', i.price)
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

comment on function public.site_content() is
  'Public: hero, layout, sections, titles, reviews, photos, prices, "Коя съм аз" and FAQ.';
revoke all on function public.site_content() from public;
grant execute on function public.site_content() to anon, authenticated;

-- p_sections: every home section once; p_blocks: slogan/actions/facts once; p_facts: award/years.
create function public.admin_save_layout(p_sections text[], p_blocks text[], p_facts text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  if not public.is_section_order(p_sections)
     or not public.is_permutation(p_blocks, array['slogan', 'actions', 'facts'])
     or not public.is_permutation(p_facts, array['award', 'years']) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.home_content
  set section_order = p_sections, hero_blocks = p_blocks, hero_facts = p_facts
  where id = 1;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;
comment on function public.admin_save_layout(text[], text[], text[]) is
  'Admin only: order of the home sections and of the parts of the first section.';
revoke all on function public.admin_save_layout(text[], text[], text[]) from public;
grant execute on function public.admin_save_layout(text[], text[], text[]) to authenticated;
