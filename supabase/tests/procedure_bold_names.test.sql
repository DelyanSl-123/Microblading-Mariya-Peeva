-- pgTAP: bold procedure names ("Удебели" in the admin price list).
begin;
select plan(6);

insert into auth.users (id, email, raw_user_meta_data) values
  ('77777777-7777-7777-7777-777777777777', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

select is(public.site_content() #> '{prices,0,items,0}' -> 'bold', 'false'::jsonb,
  'the existing procedures are not bold');

-- The calls run as "authenticated", which may not call pg_temp functions: no save helper.
select pg_temp.login('77777777-7777-7777-7777-777777777777');
select lives_ok($$select public.admin_save_prices('[{"title": "Вежди", "items": [{"name": "Микроблейдинг", "price": "249 €", "bold": true}, {"name": "Ретуш", "price": "79 €"}, {"name": "Hairstroke", "price": "279 €", "bold": "yes"}]}]')$$,
  'admin saves a bold procedure');
select is(public.site_content() #> '{prices,0,items,0}' -> 'bold', 'true'::jsonb,
  'a checked procedure is bold');
select is(public.site_content() #> '{prices,0,items,1}' -> 'bold', 'false'::jsonb,
  'a procedure without the flag is not bold (older admin page)');
select is(public.site_content() #> '{prices,0,items,2}' -> 'bold', 'false'::jsonb,
  'only JSON true makes a name bold');
reset role;

select function_privs_are('public', 'admin_save_prices', array['jsonb'], 'anon', array[]::text[],
  'a visitor still cannot save the price list');

select * from finish();
rollback;
