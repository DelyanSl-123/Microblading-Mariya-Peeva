-- pgTAP tests for the home page fonts (20261222164500_home_fonts.sql).
begin;
select plan(13);

insert into auth.users (id, email, raw_user_meta_data) values
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg', '{"full_name": "Боби"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

select function_privs_are('public', 'admin_save_fonts', array['jsonb'], 'anon', array[]::text[],
  'anon cannot save the fonts');
select function_privs_are('public', 'is_home_fonts', array['jsonb'], 'authenticated',
  array[]::text[], 'is_home_fonts() is not callable through the API');

set local role anon;
select is(public.site_content() -> 'fonts', '{}'::jsonb, 'no choice yet: the site''s own fonts');
select ok(public.site_content() ?& array['hero', 'heroLayout', 'sections', 'titles', 'reviews',
  'photos', 'prices', 'procedures', 'about', 'faq'], 'the other content is still returned');
reset role;

select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok($$select public.admin_save_fonts('{}')$$, '42501', 'admin_only',
  'a non-admin cannot change the fonts');
reset role;

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select lives_ok($$select public.admin_save_fonts(
  '{"slogan": {"font": "playfair", "size": "big"}, "text": {"font": "lora", "size": "normal"}}')$$,
  'the admin saves fonts');
select is(public.site_content() #>> '{fonts,slogan,font}', 'playfair', 'the choice is public');
select throws_ok($$select public.admin_save_fonts('{"footer": {"font": "lora", "size": "big"}}')$$,
  '22023', 'invalid_input', 'an unknown part is refused');
select throws_ok(
  $$select public.admin_save_fonts('{"text": {"font": "x;}<b>", "size": "big"}}')$$,
  '22023', 'invalid_input', 'a font is only a short name');
select throws_ok($$select public.admin_save_fonts('{"text": {"font": "lora", "size": "99px"}}')$$,
  '22023', 'invalid_input', 'an unknown size is refused');
select throws_ok($$select public.admin_save_fonts(null)$$, '22023', 'invalid_input',
  'null is refused');

-- undo: the state before the first save had no fonts
select lives_ok($$select public.admin_restore_history(
  ((public.admin_list_history('home') -> 0) ->> 'id')::bigint)$$, 'the change can be undone');
select is(public.site_content() -> 'fonts', '{}'::jsonb, 'and the site''s own fonts are back');
reset role;

select * from finish();
rollback;
