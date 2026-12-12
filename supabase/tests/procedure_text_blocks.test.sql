-- pgTAP: extra text blocks of a procedure page ("+" next to "Текст на страницата").
begin;
select plan(9);

insert into auth.users (id, email, raw_user_meta_data) values
  ('77777777-7777-7777-7777-777777777777', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

select is(public.site_content() #> '{prices,0,items,0}' -> 'blocks', '[]'::jsonb,
  'the existing procedures have no extra blocks');

-- The calls run as "authenticated", which may not call pg_temp functions: no save helper.
select pg_temp.login('77777777-7777-7777-7777-777777777777');
select lives_ok($$select public.admin_save_prices('[{"title": "Вежди", "items": [{"name": "Микроблейдинг", "price": "249 €", "blocks": [{"text": "  Обикновен   текст  "}, {"title": "Как се подготвям?", "text": "Без кафе.\n\nБез алкохол.", "collapse": true, "accent": true}, {"text": "Лилав", "accent": "yes", "collapse": false}]}, {"name": "Ретуш", "price": "79 €"}]}]')$$,
  'admin saves a procedure with text blocks');
select is(public.site_content() #> '{prices,0,items,0}' -> 'blocks',
  '[{"text": "Обикновен текст"}, {"title": "Как се подготвям?", "text": "Без кафе.\n\nБез алкохол.", "collapse": true, "accent": true}, {"text": "Лилав"}]'::jsonb,
  'blocks are cleaned and kept in order; only JSON true turns a checkbox on');
select is(public.site_content() #> '{prices,0,items,1}' -> 'blocks', '[]'::jsonb,
  'a procedure without blocks (older admin page) has none');
select throws_ok($$select public.admin_save_prices('[{"title": "Вежди", "items": [{"name": "А", "price": "1 €", "blocks": [{"text": "x", "collapse": true}]}]}]')$$,
  '22023', 'text_required', 'a collapsible block needs a title');
select throws_ok($$select public.admin_save_prices('[{"title": "Вежди", "items": [{"name": "А", "price": "1 €", "blocks": [{"title": "Само заглавие", "text": " "}]}]}]')$$,
  '22023', 'text_required', 'a block needs a text');
select throws_ok($$select public.admin_save_prices(jsonb_build_array(jsonb_build_object('title', 'Вежди', 'items', jsonb_build_array(jsonb_build_object('name', 'А', 'price', '1 €', 'blocks', (select jsonb_agg(jsonb_build_object('text', 'т')) from generate_series(1, 11))))))) $$,
  '22023', 'invalid_input', 'at most 10 blocks');
select throws_ok($$select public.admin_save_prices('[{"title": "Вежди", "items": [{"name": "А", "price": "1 €", "blocks": {"text": "x"}}]}]')$$,
  '22023', 'invalid_input', 'blocks must be a list');
reset role;

select function_privs_are('public', 'procedure_blocks', array['jsonb'], 'anon', array[]::text[],
  'a visitor cannot call the block check directly');

select * from finish();
rollback;
