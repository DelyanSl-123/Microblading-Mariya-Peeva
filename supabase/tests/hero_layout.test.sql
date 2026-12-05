-- pgTAP tests for the arrange mode: hero layout and section order saved from the home page.
begin;
select plan(12);

insert into auth.users (id, email, raw_user_meta_data) values
  ('22222222-2222-2222-2222-222222222222', 'bobi@test.bg', '{"full_name": "Боби"}'),
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

create function pg_temp.anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true);
  set local role anon;
$$;

select function_privs_are('public', 'admin_save_layout', array['text[]', 'text[]', 'text[]'],
  'anon', array[]::text[], 'anon cannot save the layout');
select function_privs_are('public', 'is_permutation', array['text[]', 'text[]'],
  'authenticated', array[]::text[], 'is_permutation() is not callable through the API');

select pg_temp.anon();
select is(public.site_content() -> 'heroLayout',
  '{"blocks": ["slogan", "actions", "facts"], "facts": ["award", "years"]}'::jsonb,
  'the hero starts in the designed order');
reset role;

select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok($$select public.admin_save_layout(
  array['results', 'reviews', 'marquee', 'services', 'about', 'process', 'faq', 'booking'],
  array['slogan', 'actions', 'facts'], array['award', 'years'])$$, '42501', 'admin_only',
  'a non-admin cannot change the layout');
reset role;

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select public.admin_save_sections(
  array['results', 'reviews', 'marquee', 'services', 'about', 'process', 'faq', 'booking'],
  '{"faq": "Въпроси"}');
select lives_ok($$select public.admin_save_layout(
  array['faq', 'results', 'reviews', 'marquee', 'services', 'about', 'process', 'booking'],
  array['facts', 'slogan', 'actions'], array['years', 'award'])$$,
  'the admin saves a new layout');
select is(public.site_content() -> 'heroLayout',
  '{"blocks": ["facts", "slogan", "actions"], "facts": ["years", "award"]}'::jsonb,
  'the hero layout is public');
select is(public.site_content() #>> '{sections,0}', 'faq', 'and so is the section order');
select is(public.site_content() -> 'titles', '{"faq": "Въпроси"}'::jsonb,
  'the section titles are kept');
select throws_ok($$select public.admin_save_layout(
  array['faq', 'results', 'reviews', 'marquee', 'services', 'about', 'process', 'booking'],
  array['slogan', 'slogan', 'actions'], array['years', 'award'])$$, '22023', 'invalid_input',
  'a hero block cannot appear twice');
select throws_ok($$select public.admin_save_layout(
  array['faq', 'results', 'reviews', 'marquee', 'services', 'about', 'process', 'booking'],
  array['slogan', 'actions'], array['years', 'award'])$$, '22023', 'invalid_input',
  'no hero block can be left out');
select throws_ok($$select public.admin_save_layout(
  array['faq', 'results', 'reviews', 'marquee', 'services', 'about', 'process', 'booking'],
  array['slogan', 'actions', 'facts'], array['years', 'photo'])$$, '22023', 'invalid_input',
  'unknown facts are refused');
select throws_ok($$select public.admin_save_layout(
  array['faq'], array['slogan', 'actions', 'facts'], array['years', 'award'])$$, '22023',
  'invalid_input', 'every section must be in the order');
reset role;

select * from finish();
rollback;
