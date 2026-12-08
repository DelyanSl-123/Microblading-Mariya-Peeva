-- pgTAP: photos of every procedure (an ordered list of uploads in the site-photos bucket).
begin;
select plan(10);

insert into auth.users (id, email, raw_user_meta_data) values
  ('66666666-6666-6666-6666-666666666666', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

-- No helper function for the save: the test runs it as "authenticated", which may not call a
-- pg_temp function; the "photos" are put in by format(%L) instead.
select is(public.site_content() #> '{prices,0,items,0,photos}', '[]'::jsonb,
  'the existing procedures have no photos');

select pg_temp.login('66666666-6666-6666-6666-666666666666');
select lives_ok(format($f$select public.admin_save_prices(jsonb_build_array(jsonb_build_object('title', 'Вежди', 'category', 'brows', 'items', jsonb_build_array(jsonb_build_object('name', 'PhiBrows', 'price', '249 €', 'photos', %L::jsonb)))))$f$, '["uploads/0123456789abcdef0123456789abcdef", "uploads/fedcba9876543210fedcba9876543210"]'),
  'admin saves a procedure with two photos');
select is(public.site_content() #> '{prices,0,items,0,photos}',
  '["uploads/0123456789abcdef0123456789abcdef", "uploads/fedcba9876543210fedcba9876543210"]'::jsonb,
  'the photos are kept in their order');

select lives_ok($$select public.admin_save_prices(
  '[{"title": "Вежди", "items": [{"name": "PhiBrows", "price": "249 €"}]}]')$$,
  'a row without photos still saves (older admin page)');
select is(public.site_content() #> '{prices,0,items,0,photos}', '[]'::jsonb, '… with none');

select throws_ok(format($f$select public.admin_save_prices(jsonb_build_array(jsonb_build_object('title', 'Вежди', 'category', 'brows', 'items', jsonb_build_array(jsonb_build_object('name', 'PhiBrows', 'price', '249 €', 'photos', %L::jsonb)))))$f$, '["https://evil.example/x.jpg"]'),
  '22023', 'invalid_input', 'a foreign address is refused');
select throws_ok(format($f$select public.admin_save_prices(jsonb_build_array(jsonb_build_object('title', 'Вежди', 'category', 'brows', 'items', jsonb_build_array(jsonb_build_object('name', 'PhiBrows', 'price', '249 €', 'photos', %L::jsonb)))))$f$, '["uploads/0123456789abcdef0123456789abcdef/../x"]'),
  '22023', 'invalid_input', 'a path outside the uploads pattern is refused');
select throws_ok(format($f$select public.admin_save_prices(jsonb_build_array(jsonb_build_object('title', 'Вежди', 'category', 'brows', 'items', jsonb_build_array(jsonb_build_object('name', 'PhiBrows', 'price', '249 €', 'photos', %L::jsonb)))))$f$, '["uploads/0123456789abcdef0123456789abcdef", "uploads/0123456789abcdef0123456789abcdef"]'),
  '22023', 'invalid_input', 'the same photo twice is refused');
select throws_ok(
  format($f$select public.admin_save_prices(jsonb_build_array(jsonb_build_object('title', 'Вежди', 'category', 'brows', 'items', jsonb_build_array(jsonb_build_object('name', 'PhiBrows', 'price', '249 €', 'photos', %L::jsonb)))))$f$, (
    select jsonb_agg(format('uploads/%s', lpad(to_hex(n), 32, '0')))
    from generate_series(1, 13) n)),
  '22023', 'invalid_input', 'more than 12 photos are refused');
select throws_ok(format($f$select public.admin_save_prices(jsonb_build_array(jsonb_build_object('title', 'Вежди', 'category', 'brows', 'items', jsonb_build_array(jsonb_build_object('name', 'PhiBrows', 'price', '249 €', 'photos', %L::jsonb)))))$f$, '{"photo": "uploads/0123456789abcdef0123456789abcdef"}'),
  '22023', 'invalid_input', 'an object instead of a list is refused');
reset role;

select * from finish();
rollback;
