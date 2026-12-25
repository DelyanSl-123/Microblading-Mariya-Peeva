-- pgTAP: procedures and prices are separate lists (procedures table, admin_save_procedures).
begin;
select plan(16);

insert into auth.users (id, email, raw_user_meta_data) values
  ('88888888-8888-8888-8888-888888888888', 'maria@test.bg', '{"full_name": "Мария"}'),
  ('99999999-9999-9999-9999-999999999999', 'client@test.bg', '{"full_name": "Клиент"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

-- every price row became a procedure, in the same order and tab
select is(jsonb_array_length(public.site_content() -> 'procedures'),
  (select count(*)::int from public.price_items), 'every price row became a procedure');
select is(public.site_content() #> '{procedures,0}',
  '{"name": "PhiBrows микроблейдинг", "category": "brows", "bold": false, "details": "",
    "cover": null, "photos": [], "blocks": [],
    "pageTitle": "Микроблейдинг на вежди в София", "price": "249 €", "duration": "",
    "lasting": "", "slug": "mikrobleyding", "sectionOf": [], "photoAlts": {}}'::jsonb,
  'the first procedure keeps its name and tab');
select is((select array_agg(p ->> 'category' order by o) from jsonb_array_elements(
           public.site_content() -> 'procedures') with ordinality x(p, o) where o in (1, 8, 11)),
  array['brows', 'lashes', 'removal'], 'each procedure is in the tab of its old price group');
select hasnt_column('public', 'price_items', 'photos', 'the price rows have no photos any more');
select is(public.site_content() #> '{prices,0,items,0}',
  '{"name": "PhiBrows микроблейдинг", "price": "249 €", "description": "", "bold": false,
    "procedure": "mikrobleyding"}'::jsonb,
  'a price row has only name, price, description, bold and its procedure');

select table_privs_are('public', 'procedures', 'anon', array[]::text[],
  'visitors cannot read the table directly');
select function_privs_are('public', 'admin_save_procedures', array['jsonb'], 'anon',
  array[]::text[], 'a visitor cannot save procedures');

select pg_temp.login('99999999-9999-9999-9999-999999999999');
select throws_ok($$select public.admin_save_procedures('[]')$$, '42501', null,
  'a client cannot save procedures');
reset role;

-- The calls run as "authenticated", which may not call pg_temp functions: no save helper.
select pg_temp.login('88888888-8888-8888-8888-888888888888');
select lives_ok($$select public.admin_save_procedures('[{"name": "Ламиниране на вежди", "category": "brows", "bold": true, "details": "Само процедура"}, {"name": "Lash lift", "category": "lashes"}]')$$,
  'admin saves procedures that have no price');
select is(public.site_content() #>> '{procedures,0,name}', 'Ламиниране на вежди',
  'a procedure without a price row is kept');
select is(jsonb_array_length(public.site_content() -> 'procedures'), 2, 'the list is replaced');
select ok(jsonb_array_length(public.site_content() -> 'prices') = 3,
  'saving procedures does not touch the price list');

select lives_ok($$select public.admin_save_prices('[{"title": "Вежди", "category": "brows", "items": [{"name": "Само цена", "price": "10 €", "photos": ["uploads/0123456789abcdef0123456789abcdef"]}]}]')$$,
  'admin saves a price row that has no procedure (older admin pages may still send photos)');
select is(public.site_content() #>> '{procedures,1,name}', 'Lash lift',
  'saving prices does not touch the procedures');

select throws_ok($$select public.admin_save_procedures('[{"name": "Х"}]')$$,
  '22023', 'invalid_input', 'a procedure needs a tab');
select throws_ok($$select public.admin_save_procedures('[{"name": " ", "category": "brows"}]')$$,
  '22023', 'text_required', 'a procedure needs a name');
reset role;

select * from finish();
rollback;
