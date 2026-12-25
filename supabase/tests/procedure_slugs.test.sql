-- pgTAP: permanent addresses, sections, price links and photo descriptions of the procedures.
begin;
select plan(27);

insert into auth.users (id, email, raw_user_meta_data) values
  ('99999999-9999-9999-9999-999999999999', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

-- what the migration filled in
select is((select array_agg(slug order by slug) from public.procedures
           where section_of is null and slug is not null),
  array['hairstroke', 'laminirane-na-migli', 'mikrobleyding', 'premahvane-na-permanenten-grim'],
  'the four pages of the list have their addresses');
select is((select page_title from public.procedures where slug = 'mikrobleyding'),
  'Микроблейдинг на вежди в София', 'and their H1');
select is((select section_of from public.procedures where slug = 'retush'),
  '["mikrobleyding", "hairstroke"]'::jsonb, 'the touch-up is a section of both brow pages');
select is((select count(*)::int from public.procedures
           where section_of = '["premahvane-na-permanenten-grim"]'::jsonb), 3,
  'the other removals are sections of one page');
select is((select procedure from public.price_items where name = 'Годишна поддръжка'),
  'poddrazhka', 'a price row is linked to its procedure');
select is((select procedure from public.price_items where name = 'Оформяне на вежди'),
  null, '"Оформяне на вежди" has no link');
select is((select count(*)::int from public.price_items i
           where i.procedure is not null
             and not exists (select 1 from public.procedures p where p.slug = i.procedure)), 0,
  'every link leads to a procedure');
select is(public.site_content() #>> '{prices,0,items,0,procedure}', 'mikrobleyding',
  'site_content() has the links');
select ok(public.site_content() -> 'procedures' @> '[{"slug": "retush", "sectionOf": ["hairstroke"]}]',
  'and the addresses');

select ok(public.is_slug('nano-removal-2'), 'a slug');
select ok(not public.is_slug(x), format('not a slug: "%s"', x))
from unnest(array['', 'A', '-a', 'a--b', 'микро', 'assets']) x;

select pg_temp.login('99999999-9999-9999-9999-999999999999');
select lives_ok($$select public.admin_save_procedures('[{"name": "Ново име", "category": "brows", "slug": "mikrobleyding", "photos": ["uploads/0123456789abcdef0123456789abcdef"], "photoAlts": {"uploads/0123456789abcdef0123456789abcdef": "Вежди"}}, {"name": "Ретуш", "category": "brows", "slug": "retush", "sectionOf": ["mikrobleyding"]}]')$$,
  'admin saves addresses, sections and descriptions');
select is(public.site_content() #>> '{procedures,0,slug}', 'mikrobleyding',
  'another name keeps the address');
select is(public.site_content() #> '{procedures,0,photoAlts}',
  '{"uploads/0123456789abcdef0123456789abcdef": "Вежди"}'::jsonb, 'the description is saved');

-- an admin page opened before this change sends neither
select lives_ok($$select public.admin_save_procedures('[{"name": "Ретуш", "category": "brows"}, {"name": "Друга", "category": "brows"}]')$$,
  'an older admin page still saves');
select is((public.site_content() -> 'procedures') #>> '{0,slug}', 'retush', 'and keeps the address');
select is((public.site_content() -> 'procedures') #> '{0,sectionOf}', '["mikrobleyding"]'::jsonb,
  'and the section');
select is((public.site_content() -> 'procedures') #>> '{1,slug}', '', 'a new one has none yet');

select throws_ok($$select public.admin_save_procedures('[{"name": "А", "category": "brows", "slug": "x"}, {"name": "Б", "category": "brows", "slug": "x"}]')$$,
  '22023', 'invalid_input', 'the same address twice is refused');
select throws_ok($$select public.admin_save_prices('[{"title": "Г", "items": [{"name": "А", "price": "1 €", "procedure": "../x"}]}]')$$,
  '22023', 'invalid_input', 'a bad link is refused');
reset role;

-- a state from before the change got the addresses too, so undo does not lose them
select set_config('test.id', (select min(id) from public.content_history where section = 'procedures')::text, true);
select pg_temp.login('99999999-9999-9999-9999-999999999999');
select lives_ok($$select public.admin_restore_history(current_setting('test.id')::bigint)$$,
  'an older state is put back');
select ok(public.site_content() -> 'procedures' @> '[{"slug": "retush", "sectionOf": ["mikrobleyding"]}]',
  'with its addresses');
reset role;

select * from finish();
rollback;
