-- pgTAP: own title and key facts (price, duration, lasting) of a procedure's page.
begin;
select plan(13);

insert into auth.users (id, email, raw_user_meta_data) values
  ('88888888-8888-8888-8888-888888888888', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

select is((select count(*)::int from public.procedures p join public.price_items i
           on i.name = p.name and i.price = p.price),
  (select count(*)::int from public.procedures),
  'every procedure starts with the price of the row with its name');
select ok((select bool_and(duration is null and lasting is null)
           from public.procedures), 'duration and lasting start empty');

select pg_temp.login('88888888-8888-8888-8888-888888888888');
select lives_ok($$select public.admin_save_procedures('[{"name": "Вежди", "category": "brows", "pageTitle": " Микроблейдинг  на вежди ", "price": "249 €", "duration": "2 часа", "lasting": "до 18 месеца"}, {"name": "Мигли", "category": "lashes", "pageTitle": "  "}]')$$,
  'admin saves an own title and facts');
select is(public.site_content() #>> '{procedures,0,pageTitle}', 'Микроблейдинг на вежди',
  'the title is saved, with its spaces tidied');
select is(public.site_content() #>> '{procedures,0,name}', 'Вежди', 'the name stays separate');
select is((public.site_content() #> '{procedures,0}') - 'name' - 'category' - 'bold' - 'details'
          - 'cover' - 'photos' - 'blocks' - 'pageTitle'
          - 'slug' - 'sectionOf' - 'photoAlts',
  '{"price": "249 €", "duration": "2 часа", "lasting": "до 18 месеца"}'::jsonb,
  'the facts are saved');
select is(public.site_content() #>> '{procedures,1,pageTitle}', '', 'a blank title means none');

select throws_ok(format($$select public.admin_save_procedures('[{"name": "Х", "category": "brows", "pageTitle": "%s"}]')$$, repeat('а', 161)),
  '22023', 'text_too_long', 'a title of 161 characters is refused');
select throws_ok(format($$select public.admin_save_procedures('[{"name": "Х", "category": "brows", "lasting": "%s"}]')$$, repeat('а', 61)),
  '22023', 'text_too_long', 'a fact of 61 characters is refused');
select throws_ok(format($$select public.admin_save_procedures('[{"name": "Х", "category": "brows", "price": "%s"}]')$$, repeat('1', 31)),
  '22023', 'text_too_long', 'a price of 31 characters is refused');
reset role;

-- a state saved before these columns existed can still be put back
update public.content_history
set snapshot = jsonb_build_object('procedures', jsonb_build_array(
  jsonb_build_object('id', 900, 'name', 'Стара', 'category', 'brows', 'bold', false,
                     'details', '', 'photos', '[]'::jsonb, 'blocks', '[]'::jsonb, 'position', 1)))
where id = (select max(id) from public.content_history where section = 'procedures');
select set_config('test.id', (select max(id) from public.content_history where section = 'procedures')::text, true);
select pg_temp.login('88888888-8888-8888-8888-888888888888');
select lives_ok($$select public.admin_restore_history(current_setting('test.id')::bigint)$$,
  'an older state without the new columns is put back');
select is(public.site_content() #>> '{procedures,0,name}', 'Стара', 'with its procedure');
select is(public.site_content() #>> '{procedures,0,price}', '', 'and an empty price');
reset role;

select * from finish();
rollback;
