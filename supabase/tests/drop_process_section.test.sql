-- pgTAP: the "Четири стъпки" section (key 'process') is gone from the home page.
begin;
select plan(4);

insert into auth.users (id, email, raw_user_meta_data) values
  ('33333333-3333-3333-3333-333333333333', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

select ok(not ('process' = any (public.home_section_keys())), 'process is no longer a section');
select ok(not (public.site_content() -> 'sections' ? 'process'),
  'the stored order no longer holds it');

select pg_temp.login('33333333-3333-3333-3333-333333333333');
select throws_ok($$select public.admin_save_sections(
  array['results', 'reviews', 'marquee', 'services', 'about', 'process', 'faq', 'booking'], '{}')$$,
  '22023', 'invalid_input', 'an order with the old section is refused');
select lives_ok($$select public.admin_save_sections(
  array['faq', 'results', 'reviews', 'marquee', 'services', 'about', 'booking'], '{}')$$,
  'the seven sections can be saved');
reset role;

select * from finish();
rollback;
