-- pgTAP: an optional text under every procedure of the price list.
begin;
select plan(9);

insert into auth.users (id, email, raw_user_meta_data) values
  ('55555555-5555-5555-5555-555555555555', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

select is(public.site_content() #>> '{prices,0,items,0,description}', '',
  'the existing procedures have no description');

select pg_temp.login('55555555-5555-5555-5555-555555555555');
select lives_ok($$select public.admin_save_prices(
  '[{"title": "Мигли", "category": "lashes", "items": [
     {"name": "Ламиниране", "price": "59 €", "description": "  Ефект до 8 седмици.\r\n\n\n\nБез удължаване.  "},
     {"name": "Lash Filler", "price": "15 €", "description": ""}]},
    {"title": "Nano", "category": "removal", "items": [
     {"name": "Вежди", "price": "89 €", "description": "Щадящо премахване."}]}]')$$,
  'admin saves descriptions in any category');
select is(public.site_content() #>> '{prices,0,items,0,description}',
  E'Ефект до 8 седмици.\n\nБез удължаване.', 'the text is trimmed, line breaks are kept');
select is(public.site_content() #>> '{prices,0,items,1,description}', '',
  'an empty description means none');
select is(public.site_content() #>> '{prices,1,items,0,description}', 'Щадящо премахване.',
  'a description in another category is kept too');

select lives_ok($$select public.admin_save_prices(
  '[{"title": "Мигли", "category": "lashes", "items": [{"name": "Ламиниране", "price": "59 €"}]}]')$$,
  'a row without a description still saves (older admin page)');
select is(public.site_content() #>> '{prices,0,items,0,description}', '',
  '… and the description is removed');

select throws_ok(
  format($$select public.admin_save_prices(%L)$$, jsonb_build_array(jsonb_build_object(
    'title', 'Мигли', 'items', jsonb_build_array(jsonb_build_object(
      'name', 'Х', 'price', '1 €', 'description', repeat('а', 601)))))),
  '22023', 'text_too_long', 'a description over 600 characters is refused');
select is(public.site_content() #>> '{prices,0,items,0,name}', 'Ламиниране',
  'a refused save changes nothing');
reset role;

select * from finish();
rollback;
