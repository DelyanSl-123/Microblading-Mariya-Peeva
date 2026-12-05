-- Home page settings the admin edits (Delyan, 2026-12-05): the text of the first section (hero),
-- the order and the titles of the sections below it, and the Google reviews.
--
-- * Visitors still read everything with one anonymous call: public.site_content() now also
--   returns "hero", "sections", "titles" and "reviews".
-- * Only the admin changes them, through admin_save_hero / admin_save_sections /
--   admin_save_reviews. The tables are not reachable through the API, like the other content.
-- * Texts may carry the simple format tags of the site ([b]…[/b], [i]…[/i], …). They are plain
--   text here; the site escapes everything and turns only those tags into fixed elements.
-- * Seeded with what the site shows today, so nothing changes for visitors until the admin
--   edits something.

-- The sections that can be moved, in the site's default order. The hero always stays first.
create function public.home_section_keys()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['results', 'reviews', 'marquee', 'services', 'about', 'process', 'faq', 'booking'];
$$;
comment on function public.home_section_keys() is 'Home page sections the admin can reorder.';
revoke all on function public.home_section_keys() from public;

-- True when p_order holds every section key exactly once.
create function public.is_section_order(p_order text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_order is not null
     and cardinality(p_order) = cardinality(public.home_section_keys())
     and p_order @> public.home_section_keys()
     and (select count(distinct k) from unnest(p_order) k) = cardinality(p_order);
$$;
comment on function public.is_section_order(text[]) is
  'True when the array is an order of all home page sections (each once).';
revoke all on function public.is_section_order(text[]) from public;

-- One row.
create table public.home_content (
  id smallint primary key default 1 check (id = 1),
  hero_line1 text not null check (char_length(hero_line1) between 1 and 120),
  hero_line2 text not null default '' check (char_length(hero_line2) <= 120),
  hero_cta_main text not null check (char_length(hero_cta_main) between 1 and 40),
  hero_cta_alt text not null check (char_length(hero_cta_alt) between 1 and 40),
  hero_years_label text not null check (char_length(hero_years_label) between 1 and 40),
  section_order text[] not null default public.home_section_keys()
    check (public.is_section_order(section_order)),
  -- Own titles of sections, e.g. {"faq": "Въпроси"}; a missing key = the site's own title.
  section_titles jsonb not null default '{}'::jsonb check (jsonb_typeof(section_titles) = 'object')
);
comment on table public.home_content is
  'Home page: hero texts and section order (admin_save_hero / admin_save_sections).';
alter table public.home_content enable row level security;
revoke all on table public.home_content from anon, authenticated;

insert into public.home_content (id, hero_line1, hero_line2, hero_cta_main, hero_cta_alt,
                                 hero_years_label)
values (1, 'Не за да бъдеш различна,', 'а за да бъдеш себе си!', 'Запиши час', 'Процедури',
        'години опит');

-- Reviews copied verbatim from the Google profile; shown newest first.
create table public.site_reviews (
  id bigint generated always as identity primary key,
  author text not null check (char_length(author) between 1 and 80),
  rating smallint not null check (rating between 1 and 5),
  review_date date not null,
  text text not null check (char_length(text) between 1 and 3000)
);
comment on table public.site_reviews is 'Google reviews on the home page (admin_save_reviews).';
alter table public.site_reviews enable row level security;
revoke all on table public.site_reviews from anon, authenticated;

-- What the site shows today (frontend/src/lib/reviews.ts, copied from Google on 2026-12-04).
insert into public.site_reviews (author, rating, review_date, text) values
  ('Кристина Асенова', 5, date '2026-12-02',
   E'Мария е невероятен професионалист с много внимание към детайла. Още преди да започнем, ми обясни всичко стъпка по стъпка и съобрази формата и цвета на веждите изцяло с чертите на лицето ми. Резултатът е супер естествен и нежен, точно какъвто исках.\nБлагодаря за търпението, вниманието и прекрасната атмосфера!\nПрепоръчвам я с две ръце!'),
  ('Velizara Kamenova', 5, date '2026-11-27',
   'Мария е чудесен човек и специалист! Спокойна, прецизна и с много опит. Отговори на всичките ми въпроси без да се изнерви, напротив почувствах се истински разбрана. А веждите станаха изключително естествени без да си личи, че са правени 🔝🔝🔝'),
  ('Monica Gerova', 5, date '2026-11-04',
   'За втора година си правя веждите при Мария. Чудесен професионалист, препоръчвам'),
  ('Petya Petkova-Pencheva', 5, date '2026-11-04',
   'Мария е страхотна! Вече две години не използвам молив за веждите си, благодарение на нея. Прецизна е в работата и много деликатна като човек.'),
  ('Bilqna Boncheva', 5, date '2026-11-04',
   'Мария е изключителен професионалист с усет към детайла и прецизност във всяко движение! Работи с внимание, търпение и истинска отдаденост към съвършения резултат. Истински артист, на когото можеш да се довериш!'),
  ('ina chaslavova', 5, date '2026-11-04',
   'Мария е изключителна и като професионалист и като човек, който разбира точно какво искаш и го прави по перфектен начин. Не се бях замисляла да си правя вежди, докато не видях направени от нея на приятелка. Естествени, оформени, изобщо не може да разбереш, че са рисувани, а така променят лицето и се чувстваш толкова красива и щастлива! Благодаря от сърце!❤️'),
  ('Maria Borisova', 5, date '2026-11-04',
   E'Мария е уникална, разбираща, истинска, човек на когото можеш да се довериш от първия миг.\nС прекрасното си отношение, с изключителния си професионализъм, с цялото си старание и опит, с чаровната си усмивка тя прави веждите да изглеждат перфектни.\nОбичам нещата да са близки до естествените линии, а тя ги прави точно такива.\nМомичета не се колебайте, доверете й се! Страхотна е!\nАз започнах да се харесвам повече, защото тя омекоти формата и строгостта в погледа ми и цялото ми излъчване.\nВинаги е готова да обясни, да избере най правилното решение за всеки и да сътвори чудеса.\nБлагодара, Мария!'),
  ('Надежда Димова', 5, date '2026-10-04',
   'Мария е страхотен специалист. Благодарение на нея сега имам по-плътни и гъсти вежди и разбира се, естествени. Съобрази формата спрямо пропорциите на лицето ми. Постоянно търси обратна връзка от клиента, с което също много ме спечели. За нея наистина е важно клиентките ѝ да са доволни. Изключително внимателно работи.'),
  ('Диана Стойнова', 5, date '2026-10-04',
   E'Страхотен професионалист! Намерих я съвсем случайно преди, може би вече 4 години, и от тогава се доверявам само на нея за веждите си, както и за миглите. За мен е важно отношението и точно то ме спечели в нея - не само, че е добра в това, което прави, но е и прекрасен слънчев човек. ☀️\nХаресвам естествено изглеждащите вежди, а тя ми ги прави точно такива. И ги прави ПЕРФЕКТНИ!\nПрепоръчвам я с две ръце 👐'),
  ('Eli Petrova', 5, date '2026-10-04',
   E'Дълги години не харесвах веждите си и все имах чувството, че нещо в тях не е както трябва. По препоръка попаднах при Мария и това се оказа едно от най-добрите решения, които съм взимала за себе си.\n\nТя не просто ми направи вежди, а ми даде точно тези, които винаги съм искала. Толкова естествени, красиви и съобразени с лицето ми, че за първи път се погледнах в огледалото и наистина ги харесах.\n\nМария е невероятен професионалист и истински перфекционист. Работи с огромно внимание към всеки детайл и личи колко много обича това, което прави. Благодаря ти, Мария, че ми даде увереност и резултат, който ме радва всеки ден!');

-- ---------------------------------------------------------------------------------------------
-- Public read: the same document as before plus "hero" and "sections"
-- ---------------------------------------------------------------------------------------------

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
  'Public: hero, sections, titles, reviews, photos, prices, "Коя съм аз" and FAQ in one JSON.';
revoke all on function public.site_content() from public;
grant execute on function public.site_content() to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------------------------

-- p_hero: {"line1": "...", "line2": "...", "ctaMain": "...", "ctaAlt": "...", "yearsLabel": "..."}
create function public.admin_save_hero(p_hero jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  if p_hero is null or jsonb_typeof(p_hero) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  insert into public.home_content (id, hero_line1, hero_line2, hero_cta_main, hero_cta_alt,
                                   hero_years_label)
  values (1,
          public.content_text(p_hero ->> 'line1', 1, 120, false),
          public.content_text(p_hero ->> 'line2', 0, 120, false),
          public.content_text(p_hero ->> 'ctaMain', 1, 40, false),
          public.content_text(p_hero ->> 'ctaAlt', 1, 40, false),
          public.content_text(p_hero ->> 'yearsLabel', 1, 40, false))
  on conflict (id) do update set
    hero_line1 = excluded.hero_line1,
    hero_line2 = excluded.hero_line2,
    hero_cta_main = excluded.hero_cta_main,
    hero_cta_alt = excluded.hero_cta_alt,
    hero_years_label = excluded.hero_years_label;
end;
$$;

-- p_sections: every key of home_section_keys() once, in the new order.
-- p_titles: {"<key>": "own title"}; an empty title (or a missing key) = the site's own title.
-- The marquee has no title.
create function public.admin_save_sections(p_sections text[], p_titles jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  v_titles jsonb := '{}'::jsonb;
  v_title text;
begin
  perform public.assert_admin();
  if not public.is_section_order(p_sections)
     or p_titles is null or jsonb_typeof(p_titles) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for t in select key, value from jsonb_each(p_titles) loop
    if t.key = 'marquee' or not (t.key = any(public.home_section_keys()))
       or jsonb_typeof(t.value) <> 'string' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_title := public.content_text(t.value #>> '{}', 0, 120, false);
    if v_title <> '' then
      v_titles := v_titles || jsonb_build_object(t.key, v_title);
    end if;
  end loop;
  update public.home_content
  set section_order = p_sections, section_titles = v_titles
  where id = 1;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- p_reviews: [{"author": "...", "rating": 5, "date": "2026-12-02", "text": "..."}] – at most 100.
-- Replaces all reviews. A date may not be in the future.
create function public.admin_save_reviews(p_reviews jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_rating int;
  v_date date;
begin
  perform public.assert_admin();
  if p_reviews is null or jsonb_typeof(p_reviews) <> 'array'
     or jsonb_array_length(p_reviews) > 100 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  delete from public.site_reviews where true;
  for r in select value from jsonb_array_elements(p_reviews) loop
    if jsonb_typeof(r.value) <> 'object'
       or jsonb_typeof(r.value -> 'rating') <> 'number'
       or coalesce(r.value ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    begin
      v_rating := (r.value ->> 'rating')::int;
      v_date := (r.value ->> 'date')::date;
    exception when others then
      raise exception 'invalid_input' using errcode = '22023';
    end;
    if v_rating not between 1 and 5 or (r.value ->> 'rating')::numeric <> v_rating
       or v_date > (now() at time zone 'Europe/Sofia')::date or v_date < date '2000-01-01' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    insert into public.site_reviews (author, rating, review_date, text)
    values (public.content_text(r.value ->> 'author', 1, 80, false), v_rating, v_date,
            public.content_text(r.value ->> 'text', 1, 3000, true));
  end loop;
end;
$$;

comment on function public.admin_save_hero(jsonb) is 'Admin only: texts of the first section.';
comment on function public.admin_save_sections(text[], jsonb) is
  'Admin only: order and titles of the home page sections.';
comment on function public.admin_save_reviews(jsonb) is 'Admin only: replaces the reviews.';
revoke all on function public.admin_save_hero(jsonb) from public;
revoke all on function public.admin_save_sections(text[], jsonb) from public;
revoke all on function public.admin_save_reviews(jsonb) from public;
grant execute on function public.admin_save_hero(jsonb) to authenticated;
grant execute on function public.admin_save_sections(text[], jsonb) to authenticated;
grant execute on function public.admin_save_reviews(jsonb) to authenticated;
