-- pgTAP tests for the home page settings: hero texts and section order.
begin;
select plan(41);

insert into auth.users (id, email, raw_user_meta_data) values
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg', '{"full_name": "Боби"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

create function pg_temp.anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true);
  set local role anon;
$$;

-- ---------------------------------------------------------------- schema & privileges
select has_table('public', 'home_content', 'home_content table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.home_content'::regclass),
  'RLS is enabled on home_content');
select table_privs_are('public', 'home_content', 'anon', array[]::text[],
  'anon cannot touch the home table directly');
select table_privs_are('public', 'home_content', 'authenticated', array[]::text[],
  'signed-in users cannot touch the home table directly');
select function_privs_are('public', 'admin_save_hero', array['jsonb'], 'anon', array[]::text[],
  'anon cannot save the hero');
select table_privs_are('public', 'site_reviews', 'anon', array[]::text[],
  'anon cannot touch the reviews table directly');
select function_privs_are('public', 'admin_save_reviews', array['jsonb'], 'anon',
  array[]::text[], 'anon cannot save reviews');
select function_privs_are('public', 'admin_save_sections', array['text[]', 'jsonb'], 'anon',
  array[]::text[], 'anon cannot save the section order');
select function_privs_are('public', 'is_section_order', array['text[]'], 'authenticated',
  array[]::text[], 'is_section_order() is not callable through the API');

-- ---------------------------------------------------------------- starting content
select pg_temp.anon();
select is(public.site_content() #>> '{hero,line1}', 'Не за да бъдеш различна,',
  'the hero starts with the current slogan');
select is(public.site_content() #>> '{hero,ctaMain}', 'Запиши час', 'and the current buttons');
select is(public.site_content() -> 'sections',
  '["results", "reviews", "marquee", "services", "about", "process", "faq", "booking"]'::jsonb,
  'sections start in the site''s order');
select is(jsonb_array_length(public.site_content() -> 'reviews'), 10, 'the 10 reviews are seeded');
select is(public.site_content() #>> '{reviews,0,author}', 'Кристина Асенова',
  'reviews come newest first');
select is(public.site_content() -> 'titles', '{}'::jsonb, 'no own titles at first');
select is(jsonb_array_length(public.site_content() -> 'faq'), 6,
  'the rest of the document is unchanged');
select throws_ok($$select public.admin_save_sections(array['results', 'reviews', 'marquee', 'services', 'about', 'process', 'faq', 'booking'], '{}')$$, '42501',
  null, 'anon cannot call an admin function');
reset role;

-- ---------------------------------------------------------------- not an admin
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok($$select public.admin_save_hero('{"line1": "x"}')$$, '42501', 'admin_only',
  'a non-admin cannot change the hero');
select throws_ok($$select public.admin_save_sections(array['results', 'reviews', 'marquee', 'services', 'about', 'process', 'faq', 'booking'], '{}')$$, '42501',
  'admin_only', 'a non-admin cannot reorder the sections');
reset role;

-- ---------------------------------------------------------------- admin: hero
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select lives_ok($$select public.admin_save_hero(
  '{"line1": "  [b]Красотата[/b]   е  в детайлите ", "line2": "", "ctaMain": "Обади се",
    "ctaAlt": "Услуги", "yearsLabel": "години с вас"}')$$, 'the admin saves the hero');
select is(public.site_content() -> 'hero',
  '{"line1": "[b]Красотата[/b] е в детайлите", "line2": "", "ctaMain": "Обади се",
    "ctaAlt": "Услуги", "yearsLabel": "години с вас"}'::jsonb,
  'texts are trimmed, format tags are kept as text, the second line may be empty');
select throws_ok($$select public.admin_save_hero(
  '{"line1": " ", "ctaMain": "a", "ctaAlt": "b", "yearsLabel": "c"}')$$, '22023', 'text_required',
  'the first line is required');
select throws_ok($$select public.admin_save_hero(
  jsonb_build_object('line1', 'a', 'ctaMain', repeat('x', 41), 'ctaAlt', 'b', 'yearsLabel', 'c'))$$,
  '22023', 'text_too_long', 'button texts are short');
select throws_ok($$select public.admin_save_hero('[]')$$, '22023', 'invalid_input',
  'the hero must be an object');

-- ---------------------------------------------------------------- admin: section order
select lives_ok($$select public.admin_save_sections(
  array['about', 'results', 'reviews', 'marquee', 'services', 'process', 'faq', 'booking'],
  '{"faq": "  Въпроси  и  отговори ", "about": "", "results": "[b]Преди[/b] и след"}')$$,
  'the admin reorders the sections and renames some');
select is(public.site_content() #>> '{sections,0}', 'about', 'the new order is public');
select is(public.site_content() -> 'titles',
  '{"faq": "Въпроси и отговори", "results": "[b]Преди[/b] и след"}'::jsonb,
  'titles are cleaned; an empty title means the site''s own one');
select throws_ok($$select public.admin_save_sections(
  array['about', 'about', 'reviews', 'marquee', 'services', 'process', 'faq', 'booking'], '{}')$$,
  '22023', 'invalid_input', 'a section cannot appear twice');
select throws_ok($$select public.admin_save_sections(array['results', 'reviews', 'marquee', 'services', 'about', 'process', 'faq', 'booking'],
  '{"marquee": "Лента"}')$$, '22023', 'invalid_input', 'the marquee has no title');
select throws_ok($$select public.admin_save_sections(array['results', 'reviews', 'marquee', 'services', 'about', 'process', 'faq', 'booking'],
  jsonb_build_object('faq', repeat('x', 121)))$$, '22023', 'text_too_long', 'titles are short');
select throws_ok($$select public.admin_save_sections(array['about', 'results'], '{}')$$,
  '22023', 'invalid_input', 'no section can be left out');
select throws_ok($$select public.admin_save_sections(
  array['hero', 'results', 'reviews', 'marquee', 'services', 'process', 'faq', 'booking'], '{}')$$,
  '22023', 'invalid_input', 'unknown sections are refused');

-- ---------------------------------------------------------------- admin: reviews
select lives_ok($$select public.admin_save_reviews('[
  {"author": " Ана ", "rating": 4, "date": "2026-11-01", "text": "Много добре.\n\n\n\nБлагодаря!"},
  {"author": "Бети", "rating": 5, "date": "2026-11-20", "text": "Супер"}]')$$,
  'the admin replaces the reviews');
select is(public.site_content() -> 'reviews',
  '[{"author": "Бети", "rating": 5, "date": "2026-11-20", "text": "Супер"},
    {"author": "Ана", "rating": 4, "date": "2026-11-01", "text": "Много добре.\n\nБлагодаря!"}]'::jsonb,
  'reviews are public, newest first, cleaned');
select throws_ok($$select public.admin_save_reviews(
  '[{"author": "А", "rating": 6, "date": "2026-11-01", "text": "x"}]')$$, '22023', 'invalid_input',
  'stars are 1 to 5');
select throws_ok($$select public.admin_save_reviews(
  '[{"author": "А", "rating": 4.5, "date": "2026-11-01", "text": "x"}]')$$, '22023',
  'invalid_input', 'stars are whole numbers');
select throws_ok($$select public.admin_save_reviews(jsonb_build_array(jsonb_build_object(
  'author', 'А', 'rating', 5, 'date', to_char(now() + interval '3 days', 'YYYY-MM-DD'),
  'text', 'x')))$$, '22023', 'invalid_input', 'a review cannot be from the future');
select throws_ok($$select public.admin_save_reviews(
  '[{"author": "А", "rating": 5, "date": "2026-02-30", "text": "x"}]')$$, '22023',
  'invalid_input', 'the date must exist');
select throws_ok($$select public.admin_save_reviews(
  '[{"author": " ", "rating": 5, "date": "2026-11-01", "text": "x"}]')$$, '22023',
  'text_required', 'the name is required');
select lives_ok($$select public.admin_save_reviews('[]')$$, 'all reviews can be removed');
select is(public.site_content() -> 'reviews', '[]'::jsonb, 'then there are none');
reset role;

select * from finish();
rollback;
