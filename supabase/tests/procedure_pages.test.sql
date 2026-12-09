-- pgTAP: the own page of every procedure – its main photo ("cover") and text ("details").
begin;
select plan(8);

insert into auth.users (id, email, raw_user_meta_data) values
  ('77777777-7777-7777-7777-777777777777', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

select is(public.site_content() #> '{prices,0,items,0}' -> 'details', '""'::jsonb,
  'the existing procedures have no page text');
select is(public.site_content() #> '{prices,0,items,0}' -> 'cover', 'null'::jsonb,
  '… and no main photo');

-- The calls run as "authenticated", which may not call pg_temp functions: no save helper.
select pg_temp.login('77777777-7777-7777-7777-777777777777');
select lives_ok($$select public.admin_save_prices('[{"title": "Вежди", "items": [{"name": "PhiBrows", "price": "249 €", "details": "Ред 1\nРед 2", "cover": "uploads/0123456789abcdef0123456789abcdef"}]}]')$$,
  'admin saves the text and the main photo of a procedure');
select is(public.site_content() #> '{prices,0,items,0}' -> 'details', to_jsonb(E'Ред 1\nРед 2'::text),
  'the text keeps its line break');
select is(public.site_content() #> '{prices,0,items,0}' ->> 'cover',
  'uploads/0123456789abcdef0123456789abcdef'::text, 'the main photo is kept');

select throws_ok($$select public.admin_save_prices('[{"title": "Вежди", "items": [{"name": "PhiBrows", "price": "249 €", "cover": "https://evil.example/x.jpg"}]}]')$$,
  '22023', 'invalid_input', 'a foreign address as main photo is refused');
select throws_ok(format($f$select public.admin_save_prices(jsonb_build_array(jsonb_build_object('title', 'Вежди', 'items', jsonb_build_array(jsonb_build_object('name', 'PhiBrows', 'price', '249 €', 'details', %L::text)))))$f$, repeat('х', 4001)),
  '22023', 'text_too_long', 'a page text over 4000 characters is refused');
select lives_ok($$select public.admin_save_prices('[{"title": "Вежди", "items": [{"name": "PhiBrows", "price": "249 €", "cover": ""}]}]')$$,
  'an empty main photo means none (older admin page)');
reset role;

select * from finish();
rollback;
