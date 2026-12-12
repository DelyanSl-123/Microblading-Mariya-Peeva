-- pgTAP tests for the content the admin edits: photos, price list, "Коя съм аз", FAQ.
begin;
select plan(53);

insert into auth.users (id, email, raw_user_meta_data) values
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg', '{"full_name": "Боби"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

create function pg_temp.anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true);
  set local role anon;
$$;

-- Photo ids as the API sees them (the table itself is not readable by API roles).
create function pg_temp.photo_ids() returns bigint[] language sql stable as $$
  select array_agg((p ->> 'id')::bigint order by o)
  from jsonb_array_elements(public.site_content() -> 'photos') with ordinality as x(p, o);
$$;
create function pg_temp.photo_id(p_path text) returns bigint language sql stable as $$
  select (p ->> 'id')::bigint
  from jsonb_array_elements(public.site_content() -> 'photos') p where p ->> 'path' = p_path;
$$;
grant execute on function pg_temp.photo_ids() to anon, authenticated;
grant execute on function pg_temp.photo_id(text) to anon, authenticated;

-- ---------------------------------------------------------------- schema & privileges
select has_table('public', t, format('%s table exists', t))
from unnest(array['site_photos', 'price_groups', 'price_items', 'about_content', 'about_points',
                  'faq_items']) t;
select ok(bool_and(relrowsecurity), 'RLS is enabled on every content table')
from pg_class
where oid in ('public.site_photos'::regclass, 'public.price_groups'::regclass,
              'public.price_items'::regclass, 'public.about_content'::regclass,
              'public.about_points'::regclass, 'public.faq_items'::regclass);
select table_privs_are('public', 'faq_items', 'anon', array[]::text[],
  'anon cannot touch the FAQ table directly');
select table_privs_are('public', 'site_photos', 'authenticated', array[]::text[],
  'signed-in users cannot touch the photos table directly');
select function_privs_are('public', 'site_content', array[]::text[], 'anon', array['EXECUTE'],
  'anon can read the site content');
select function_privs_are('public', 'admin_save_faq', array['jsonb'], 'anon', array[]::text[],
  'anon cannot save the FAQ');
select function_privs_are('public', 'admin_add_photo', array['text', 'text'], 'anon',
  array[]::text[], 'anon cannot add photos');
select function_privs_are('public', 'content_text', array['text', 'integer', 'integer', 'boolean'],
  'authenticated', array[]::text[], 'content_text() is not callable through the API');

-- ---------------------------------------------------------------- starting content
select pg_temp.anon();
select is(jsonb_array_length(public.site_content() -> 'photos'), 9, 'the 9 site photos are seeded');
select is(public.site_content() #>> '{photos,0,path}', 'builtin/ba-01', 'photos are in order');
select is(jsonb_array_length(public.site_content() -> 'prices'), 3, '3 price groups are seeded');
select is(public.site_content() #>> '{prices,0,items,0,price}', '249 €',
  'the first price is PhiBrows 249 €');
select is(public.site_content() #>> '{prices,2,items,2,price}', '89–139 €',
  'price ranges are kept as text');
select is(jsonb_array_length(public.site_content() -> 'faq'), 6, '6 FAQ entries are seeded');
select is(jsonb_array_length(public.site_content() #> '{about,points}'), 3,
  '3 "Коя съм аз" points are seeded');
select throws_ok($$select public.admin_save_faq('[]')$$, '42501', null,
  'anon cannot call an admin function');
reset role;

-- ---------------------------------------------------------------- a non-admin cannot edit
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok($$select public.admin_save_faq('[]')$$, '42501', 'admin_only',
  'a non-admin account cannot save the FAQ');
select throws_ok($$select public.admin_save_prices('[]')$$, '42501', 'admin_only',
  'a non-admin account cannot save prices');
select throws_ok($$select public.admin_delete_photo(1)$$, '42501', 'admin_only',
  'a non-admin account cannot delete photos');
reset role;

-- ---------------------------------------------------------------- admin: FAQ
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select lives_ok($$select public.admin_save_faq(
  '[{"question": "  Нов   въпрос?  ", "answer": "Първи ред.\r\n\r\n\r\n  Втори ред.  "},
    {"question": "Втори въпрос?", "answer": "Отговор <b>с таг</b>"}]')$$,
  'admin saves the FAQ');
select is(public.site_content() #>> '{faq,0,question}', 'Нов въпрос?',
  'spaces in a question are collapsed');
select is(public.site_content() #>> '{faq,0,answer}', E'Първи ред.\n\nВтори ред.',
  'an answer keeps one empty line between paragraphs');
select is(public.site_content() #>> '{faq,1,answer}', 'Отговор <b>с таг</b>',
  'text is stored as typed (the site escapes it when showing it)');
select lives_ok($$select public.admin_save_faq('[]')$$, 'the FAQ can be emptied');
select is(jsonb_array_length(public.site_content() -> 'faq'), 0, 'no FAQ entries left');
select throws_ok($$select public.admin_save_faq('[{"question": "  ", "answer": "Отговор"}]')$$,
  '22023', 'text_required', 'an empty question is rejected');
select throws_ok(
  format($$select public.admin_save_faq('[{"question": "Въпрос?", "answer": "%s"}]')$$,
         repeat('а', 2001)),
  '22023', 'text_too_long', 'a too long answer is rejected');
select throws_ok(
  format($$select public.admin_save_faq(%L)$$,
         (select jsonb_agg(jsonb_build_object('question', 'Въпрос?', 'answer', 'Отговор'))
          from generate_series(1, 31))),
  '22023', 'invalid_input', 'more than 30 questions are rejected');
select throws_ok($$select public.admin_save_faq('{"question": "x"}')$$, '22023', 'invalid_input',
  'an object instead of a list is rejected');

-- ---------------------------------------------------------------- admin: prices
select lives_ok($$select public.admin_save_prices(
  '[{"title": "Вежди", "items": [{"name": "Микроблейдинг", "price": "260 €"},
                                 {"name": "Ретуш", "price": "от 80 €"}]}]')$$,
  'admin saves a new price list');
select is(public.site_content() -> 'prices',
  '[{"title": "Вежди", "category": "brows",
     "items": [{"name": "Микроблейдинг", "price": "260 €", "description": "", "photos": [], "details": "", "cover": null, "bold": false, "blocks": []},
               {"name": "Ретуш", "price": "от 80 €", "description": "", "photos": [], "details": "", "cover": null, "bold": false, "blocks": []}]}]'::jsonb,
  'the new price list replaces the old one');
select throws_ok($$select public.admin_save_prices('[{"title": "Празна", "items": []}]')$$,
  '22023', 'invalid_input', 'a group without rows is rejected');
select throws_ok(
  $$select public.admin_save_prices('[{"title": "Вежди", "items": [{"name": "Х", "price": ""}]}]')$$,
  '22023', 'text_required', 'a row without a price is rejected');
select is(public.site_content() #>> '{prices,0,items,0,price}', '260 €',
  'a rejected save changes nothing');

-- ---------------------------------------------------------------- admin: about
select lives_ok($$select public.admin_save_about(
  '{"quote": "Цитат", "intro": "Ред 1\nРед 2", "points": [{"title": "Опит", "text": ""}]}')$$,
  'admin saves "Коя съм аз"');
select is(public.site_content() -> 'about',
  '{"quote": "Цитат", "intro": "Ред 1\nРед 2", "points": [{"title": "Опит", "text": ""}]}'::jsonb,
  'the about texts are replaced');
select throws_ok(
  format($$select public.admin_save_about(%L)$$, jsonb_build_object('quote', '', 'intro', '',
    'points', (select jsonb_agg(jsonb_build_object('title', 'Т', 'text', ''))
               from generate_series(1, 7)))),
  '22023', 'invalid_input', 'more than 6 points are rejected');

-- ---------------------------------------------------------------- admin: photos
select ok(public.admin_add_photo('uploads/0123456789abcdef0123456789abcdef', 'Нова снимка') > 0,
  'admin adds an uploaded photo');
select is(public.site_content() #>> '{photos,9,path}', 'uploads/0123456789abcdef0123456789abcdef',
  'a new photo goes to the end');
select throws_ok($$select public.admin_add_photo('builtin/ba-10', 'Снимка')$$, '22023',
  'invalid_input', 'only upload paths can be added');
select throws_ok($$select public.admin_add_photo('uploads/../../x', 'Снимка')$$, '22023',
  'invalid_input', 'a path outside uploads/ is rejected');
select throws_ok($$select public.admin_add_photo('uploads/0123456789abcdef0123456789abcde0', ' ')$$,
  '22023', 'text_required', 'a photo needs a description');
select lives_ok(
  format($$select public.admin_update_photo(%s, 'Ново описание')$$,
         pg_temp.photo_id('builtin/ba-01')),
  'admin changes a description');
select lives_ok(
  format($$select public.admin_order_photos(%L)$$,
         (select array_agg(x order by o desc) from unnest(pg_temp.photo_ids()) with ordinality u(x, o))),
  'admin reverses the order');
select is(public.site_content() #>> '{photos,0,path}', 'uploads/0123456789abcdef0123456789abcdef',
  'the new order is used');
select throws_ok(
  format($$select public.admin_order_photos(%L)$$,
         (pg_temp.photo_ids())[1:3]),
  '22023', 'invalid_input', 'an order that leaves photos out is rejected');
select is(public.admin_delete_photo(pg_temp.photo_id('builtin/ba-01')),
  'builtin/ba-01', 'deleting returns the photo path');
select throws_ok($$select public.admin_delete_photo(-1)$$, 'P0002', 'not_found',
  'deleting a missing photo says so');
reset role;

select * from finish();
rollback;
