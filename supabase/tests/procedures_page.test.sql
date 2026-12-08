-- pgTAP: procedures have their own page – the home section 'services' is gone and every price
-- group has a category (tab of the procedures page).
begin;
select plan(11);

insert into auth.users (id, email, raw_user_meta_data) values
  ('44444444-4444-4444-4444-444444444444', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

-- ---------------------------------------------------------------- home sections
select ok(not ('services' = any (public.home_section_keys())), 'services is no longer a section');
select ok(not (public.site_content() -> 'sections' ? 'services'),
  'the stored order no longer holds it');

-- ---------------------------------------------------------------- seeded categories
select is(
  (select jsonb_agg(g -> 'category') from jsonb_array_elements(public.site_content() -> 'prices') g),
  '["brows", "lashes", "removal"]'::jsonb,
  'the seeded groups get brows, lashes and removal from their titles');

select pg_temp.login('44444444-4444-4444-4444-444444444444');
select throws_ok($$select public.admin_save_sections(
  array['results', 'reviews', 'marquee', 'services', 'about', 'faq', 'booking'], '{}')$$,
  '22023', 'invalid_input', 'an order with the old section is refused');
select throws_ok($$select public.admin_save_sections(
  array['results', 'reviews', 'marquee', 'about', 'faq', 'booking'], '{"services": "Процедури"}')$$,
  '22023', 'invalid_input', 'a title for the old section is refused');

-- ---------------------------------------------------------------- admin: categories
select lives_ok($$select public.admin_save_prices(
  '[{"title": "Мигли", "category": "lashes", "items": [{"name": "Ламиниране", "price": "59 €"}]},
    {"title": "Nano", "category": "removal", "items": [{"name": "Вежди", "price": "89 €"}]}]')$$,
  'admin saves groups with categories');
select is(public.site_content() #>> '{prices,1,category}', 'removal', 'the category is kept');
select lives_ok($$select public.admin_save_prices(
  '[{"title": "Стара страница", "items": [{"name": "Х", "price": "1 €"}]}]')$$,
  'a group without a category still saves (older admin page)');
select is(public.site_content() #>> '{prices,0,category}', 'brows', '… as brows');
select throws_ok($$select public.admin_save_prices(
  '[{"title": "Устни", "category": "lips", "items": [{"name": "Х", "price": "1 €"}]}]')$$,
  '22023', 'invalid_input', 'an unknown category is refused');
select is(public.site_content() #>> '{prices,0,title}', 'Стара страница',
  'a refused save changes nothing');
reset role;

select * from finish();
rollback;
