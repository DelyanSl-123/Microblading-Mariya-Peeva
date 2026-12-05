-- Site content the admin edits (Delyan, 2026-12-05): before/after photos, the price list,
-- the "Коя съм аз" texts and the FAQ.
--
-- * Visitors read everything with one anonymous call: public.site_content().
-- * Only the admin changes it, through the admin_* functions below (the tables themselves are
--   not reachable through the API, like work_days).
-- * Uploaded photos live in the public Storage bucket "site-photos" (Free plan: 1 GB). The
--   browser fits every photo into a 4:5 frame and uploads two small JPEGs (800 and 1600 px wide,
--   about 0.5 MB together), so even hundreds of photos stay far below the limit.
-- * The current site content is copied in as the starting point, so nothing changes for
--   visitors until the admin edits something.

-- ---------------------------------------------------------------------------------------------
-- Text helper
-- ---------------------------------------------------------------------------------------------

-- Cleans admin text: drops control characters, trims every line and the whole text, keeps at
-- most one empty line between paragraphs (single-line fields lose all line breaks).
-- Raises 'text_required' / 'text_too_long' (errcode 22023) instead of silently cutting.
create function public.content_text(p_value text, p_min int, p_max int, p_multiline boolean)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := coalesce(p_value, '');
begin
  v := replace(replace(v, E'\r\n', E'\n'), E'\r', E'\n');
  v := regexp_replace(v, E'[\\x01-\\x09\\x0B-\\x1F\\x7F]', ' ', 'g');
  if p_multiline then
    v := regexp_replace(v, E'[ \\u00A0]+', ' ', 'g');
    v := regexp_replace(v, E' *\\n *', E'\n', 'g');
    v := regexp_replace(v, E'\\n{3,}', E'\n\n', 'g');
  else
    v := regexp_replace(v, E'\\s+', ' ', 'g');
  end if;
  v := btrim(v, E' \n');
  if char_length(v) < p_min then
    raise exception 'text_required' using errcode = '22023';
  end if;
  if char_length(v) > p_max then
    raise exception 'text_too_long' using errcode = '22023';
  end if;
  return v;
end;
$$;

comment on function public.content_text(text, int, int, boolean) is
  'Normalises admin text and enforces its length (text_required / text_too_long).';
revoke all on function public.content_text(text, int, int, boolean) from public;

-- ---------------------------------------------------------------------------------------------
-- Tables (RPC-only, like work_days)
-- ---------------------------------------------------------------------------------------------

-- path: 'builtin/ba-01' = a photo shipped with the site (frontend/public/images/results),
--       'uploads/<32 hex>' = an upload in the site-photos bucket (<path>-800.jpg, -1600.jpg).
create table public.site_photos (
  id bigint generated always as identity primary key,
  path text not null unique
    check (path ~ '^(builtin/ba-[0-9]{2}|uploads/[0-9a-f]{32})$'),
  alt text not null check (char_length(alt) between 3 and 200),
  position int not null,
  created_at timestamptz not null default now()
);

create table public.price_groups (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 1 and 80),
  position int not null
);

create table public.price_items (
  id bigint generated always as identity primary key,
  group_id bigint not null references public.price_groups (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  price text not null check (char_length(price) between 1 and 30),
  position int not null
);

create index price_items_group_id_idx on public.price_items (group_id);

-- One row: the quote and an optional text under it.
create table public.about_content (
  id smallint primary key default 1 check (id = 1),
  quote text not null default '' check (char_length(quote) <= 300),
  intro text not null default '' check (char_length(intro) <= 1500)
);

create table public.about_points (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 1 and 80),
  text text not null default '' check (char_length(text) <= 200),
  position int not null
);

create table public.faq_items (
  id bigint generated always as identity primary key,
  question text not null check (char_length(question) between 3 and 200),
  answer text not null check (char_length(answer) between 3 and 2000),
  position int not null
);

comment on table public.site_photos is 'Before/after photos on the home page (admin edits).';
comment on table public.price_groups is 'Price list groups (admin edits via admin_save_prices).';
comment on table public.price_items is 'Price list rows (admin edits via admin_save_prices).';
comment on table public.about_content is '"Коя съм аз": quote and text (admin_save_about).';
comment on table public.about_points is '"Коя съм аз": the short points (admin_save_about).';
comment on table public.faq_items is 'FAQ on the home page (admin edits via admin_save_faq).';

alter table public.site_photos enable row level security;
alter table public.price_groups enable row level security;
alter table public.price_items enable row level security;
alter table public.about_content enable row level security;
alter table public.about_points enable row level security;
alter table public.faq_items enable row level security;

revoke all on table public.site_photos, public.price_groups, public.price_items,
  public.about_content, public.about_points, public.faq_items from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Public read
-- ---------------------------------------------------------------------------------------------

create function public.site_content()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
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
  'Public: photos, price list, "Коя съм аз" and FAQ in one JSON document.';
revoke all on function public.site_content() from public;
grant execute on function public.site_content() to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin: photos
-- ---------------------------------------------------------------------------------------------

-- Adds an uploaded photo at the end of the gallery. Returns its id.
create function public.admin_add_photo(p_path text, p_alt text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  perform public.assert_admin();
  if p_path is null or p_path !~ '^uploads/[0-9a-f]{32}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if (select count(*) from public.site_photos) >= 200 then
    raise exception 'too_many' using errcode = '22023';
  end if;
  insert into public.site_photos (path, alt, position)
  values (p_path, public.content_text(p_alt, 3, 200, false),
          coalesce((select max(position) from public.site_photos), 0) + 1)
  returning id into v_id;
  return v_id;
end;
$$;

-- Changes a photo's description (alt text for screen readers and search engines).
create function public.admin_update_photo(p_id bigint, p_alt text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.site_photos set alt = public.content_text(p_alt, 3, 200, false)
  where id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Removes a photo from the gallery and returns its path, so the browser can delete the files
-- of an upload from Storage (photos shipped with the site have no files there).
create function public.admin_delete_photo(p_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  perform public.assert_admin();
  delete from public.site_photos where id = p_id returning path into v_path;
  if v_path is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return v_path;
end;
$$;

-- New order of the gallery: p_ids must list every photo exactly once.
create function public.admin_order_photos(p_ids bigint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  if p_ids is null or array_position(p_ids, null) is not null
     or cardinality(p_ids) <> (select count(*) from public.site_photos)
     or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or exists (select 1 from unnest(p_ids) x
                where not exists (select 1 from public.site_photos p where p.id = x)) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.site_photos p set position = o.ord
  from unnest(p_ids) with ordinality as o(id, ord)
  where p.id = o.id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Admin: price list, "Коя съм аз", FAQ (each saved as a whole, in one transaction)
-- ---------------------------------------------------------------------------------------------

-- p_groups: [{"title": "...", "items": [{"name": "...", "price": "249 €"}, ...]}, ...]
-- At most 20 groups with 1–40 rows each.
create function public.admin_save_prices(p_groups jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g record;
  i record;
  v_group bigint;
begin
  perform public.assert_admin();
  if p_groups is null or jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) > 20 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  delete from public.price_groups;
  for g in select value, ordinality from jsonb_array_elements(p_groups) with ordinality loop
    if jsonb_typeof(g.value) <> 'object' or jsonb_typeof(g.value -> 'items') <> 'array'
       or jsonb_array_length(g.value -> 'items') not between 1 and 40 then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    insert into public.price_groups (title, position)
    values (public.content_text(g.value ->> 'title', 1, 80, false), g.ordinality)
    returning id into v_group;
    for i in select value, ordinality from jsonb_array_elements(g.value -> 'items') with ordinality loop
      if jsonb_typeof(i.value) <> 'object' then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      insert into public.price_items (group_id, name, price, position)
      values (v_group,
              public.content_text(i.value ->> 'name', 1, 160, false),
              public.content_text(i.value ->> 'price', 1, 30, false),
              i.ordinality);
    end loop;
  end loop;
end;
$$;

-- p_about: {"quote": "...", "intro": "...", "points": [{"title": "...", "text": "..."}]}
-- At most 6 points.
create function public.admin_save_about(p_about jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b record;
begin
  perform public.assert_admin();
  if p_about is null or jsonb_typeof(p_about) <> 'object'
     or jsonb_typeof(p_about -> 'points') <> 'array'
     or jsonb_array_length(p_about -> 'points') > 6 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  insert into public.about_content (id, quote, intro)
  values (1, public.content_text(p_about ->> 'quote', 0, 300, false),
             public.content_text(p_about ->> 'intro', 0, 1500, true))
  on conflict (id) do update set quote = excluded.quote, intro = excluded.intro;
  delete from public.about_points;
  for b in select value, ordinality from jsonb_array_elements(p_about -> 'points') with ordinality loop
    if jsonb_typeof(b.value) <> 'object' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    insert into public.about_points (title, text, position)
    values (public.content_text(b.value ->> 'title', 1, 80, false),
            public.content_text(b.value ->> 'text', 0, 200, false),
            b.ordinality);
  end loop;
end;
$$;

-- p_items: [{"question": "...", "answer": "..."}, ...] – at most 30.
create function public.admin_save_faq(p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f record;
begin
  perform public.assert_admin();
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 30 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  delete from public.faq_items;
  for f in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if jsonb_typeof(f.value) <> 'object' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    insert into public.faq_items (question, answer, position)
    values (public.content_text(f.value ->> 'question', 3, 200, false),
            public.content_text(f.value ->> 'answer', 3, 2000, true),
            f.ordinality);
  end loop;
end;
$$;

comment on function public.admin_add_photo(text, text) is 'Admin only: adds an uploaded photo.';
comment on function public.admin_update_photo(bigint, text) is 'Admin only: photo description.';
comment on function public.admin_delete_photo(bigint) is 'Admin only: removes a photo, returns its path.';
comment on function public.admin_order_photos(bigint[]) is 'Admin only: new gallery order.';
comment on function public.admin_save_prices(jsonb) is 'Admin only: replaces the price list.';
comment on function public.admin_save_about(jsonb) is 'Admin only: replaces the "Коя съм аз" texts.';
comment on function public.admin_save_faq(jsonb) is 'Admin only: replaces the FAQ.';

revoke all on function public.admin_add_photo(text, text) from public;
revoke all on function public.admin_update_photo(bigint, text) from public;
revoke all on function public.admin_delete_photo(bigint) from public;
revoke all on function public.admin_order_photos(bigint[]) from public;
revoke all on function public.admin_save_prices(jsonb) from public;
revoke all on function public.admin_save_about(jsonb) from public;
revoke all on function public.admin_save_faq(jsonb) from public;
grant execute on function public.admin_add_photo(text, text) to authenticated;
grant execute on function public.admin_update_photo(bigint, text) to authenticated;
grant execute on function public.admin_delete_photo(bigint) to authenticated;
grant execute on function public.admin_order_photos(bigint[]) to authenticated;
grant execute on function public.admin_save_prices(jsonb) to authenticated;
grant execute on function public.admin_save_about(jsonb) to authenticated;
grant execute on function public.admin_save_faq(jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Storage: public bucket for uploaded photos, only the admin may write
-- ---------------------------------------------------------------------------------------------

-- Guarded: a bare local Postgres (unit tests) has no storage schema, and an older local storage
-- schema may lack the limit columns.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not found – skipping the site-photos bucket';
    return;
  end if;

  insert into storage.buckets (id, name, public)
  values ('site-photos', 'site-photos', true)
  on conflict (id) do update set public = true;

  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets'
               and column_name = 'file_size_limit') then
    execute $q$update storage.buckets set file_size_limit = 3145728 where id = 'site-photos'$q$;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets'
               and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set allowed_mime_types = array['image/jpeg']
                where id = 'site-photos'$q$;
  end if;

  execute $q$
    create policy "site-photos: admin reads"
      on storage.objects for select to authenticated
      using (bucket_id = 'site-photos' and (select public.is_admin()))
  $q$;
  execute $q$
    create policy "site-photos: admin uploads"
      on storage.objects for insert to authenticated
      with check (bucket_id = 'site-photos' and (select public.is_admin())
                  and name ~ '^uploads/[0-9a-f]{32}-(800|1600)\.jpg$')
  $q$;
  execute $q$
    create policy "site-photos: admin deletes"
      on storage.objects for delete to authenticated
      using (bucket_id = 'site-photos' and (select public.is_admin()))
  $q$;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Starting content = what the site shows today
-- ---------------------------------------------------------------------------------------------

insert into public.site_photos (path, alt, position)
select format('builtin/ba-%s', lpad(n::text, 2, '0')),
       format('Вежди преди и след процедура PhiBrows при Мария Пеева – резултат %s', n),
       n
from generate_series(1, 9) n;

with g(title, position, items) as (
  values
    ('Перманентен грим', 1, jsonb_build_array(
      jsonb_build_array('PhiBrows микроблейдинг', '249 €'),
      jsonb_build_array('Микропигментация косъм по косъм', '279 €'),
      jsonb_build_array('Микроблейдинг + шейдинг', '249 €'),
      jsonb_build_array('Ретуш (до 8 седмици след процедура)', '79 €'),
      jsonb_build_array('Годишна поддръжка', '169 €'),
      jsonb_build_array('Годишна поддръжка за нови клиенти', '199 €'),
      jsonb_build_array('Оформяне на вежди', '12 €'))),
    ('Процедури за мигли', 2, jsonb_build_array(
      jsonb_build_array('Ламиниране + боядисване', '59 €'),
      jsonb_build_array('Кератинова терапия Lash Filler', '15 €'),
      jsonb_build_array('Lash Filler + боядисване', '19 €'))),
    ('Nano Removal', 3, jsonb_build_array(
      jsonb_build_array('Вежди, устни, очна линия', '89 €'),
      jsonb_build_array('Татуировка до 10 см', '89 €'),
      jsonb_build_array('Татуировка от 10 до 20 см', '89–139 €'),
      jsonb_build_array('SOS премахване на микроблейдинг до 24 часа след процедурата', '99 €')))
), ins as (
  insert into public.price_groups (title, position)
  select title, position from g
  returning id, position
)
insert into public.price_items (group_id, name, price, position)
select ins.id, it.value ->> 0, it.value ->> 1, it.ordinality
from ins
join g on g.position = ins.position
cross join lateral jsonb_array_elements(g.items) with ordinality as it(value, ordinality);

insert into public.about_content (id, quote, intro)
values (1, '„Най-хубавият комплимент е, когато никой не разбира, че веждите ти са татуирани.“', '');

insert into public.about_points (title, text, position) values
  ('Индивидуален подход', 'Форма и нюанс според чертите ти', 1),
  ('Планиране преди процедура', 'Скица и избор на цвят заедно', 2),
  ('Грижа след процедурата', 'Ясни насоки за следващите стъпки', 3);

insert into public.faq_items (question, answer, position) values
  ('Боли ли процедурата?',
   'Използвам локален анестетичен крем, затова повечето клиентки усещат само леко драскане. Процедурата е спокойна и можеш да спреш за почивка по всяко време.', 1),
  ('Колко време трае ефектът?',
   'Обикновено между 12 и 24 месеца — зависи от типа кожа, грижата и излагането на слънце. Годишното освежаване поддържа цвета наситен и формата ясна.', 2),
  ('Как да се подготвя преди процедурата?',
   '24 часа преди процедурата избягвай алкохол, кафе и разредители на кръвта. Две седмици преди това не прави пилинг и не се излагай продължително на слънце в зоната.', 3),
  ('Как да се грижа след процедурата?',
   'Първите 7–10 дни пази зоната суха, не я търкай и не използвай грим върху нея. Нанасяй мехлема, който ще ти дам, и не бели коричките — ще паднат сами.', 4),
  ('Колко струва ретушът (корекцията)?',
   'Ретушът до 8 седмици след процедурата е 79 €. Тогава доизграждаме формата и цвета за дълготраен резултат.', 5),
  ('Кога процедурата не е подходяща?',
   'По време на бременност и кърмене, при активни кожни възпаления в зоната, при прием на ретиноиди или антикоагуланти и при някои хронични заболявания. На консултацията ще обсъдим всичко подробно.', 6);
