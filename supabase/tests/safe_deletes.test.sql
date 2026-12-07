-- pgTAP: every DELETE/UPDATE in our functions has a WHERE clause, because Supabase runs API
-- requests with pg_safeupdate, which rejects them otherwise (the price list could not be saved).
begin;
select plan(5);

select is(
  (select array_agg(distinct p.proname::text order by p.proname::text)
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace,
   lateral regexp_split_to_table(p.prosrc, ';') as stmt
   where n.nspname = 'public'
     and stmt ~* '\m(delete\s+from|update)\s+public\.'
     and stmt !~* '\mwhere\M'),
  null,
  'no function in public deletes or updates without a WHERE clause');

insert into auth.users (id, email, raw_user_meta_data) values
  ('44444444-4444-4444-4444-444444444444', 'maria@test.bg', '{"full_name": "Мария"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

-- Load pg_safeupdate where the server has it (the Supabase image in CI does), as the API does.
do $$
begin
  load 'safeupdate';
exception when others then
  raise notice 'safeupdate is not installed here; the saves run without it';
end;
$$;

select pg_temp.login('44444444-4444-4444-4444-444444444444');
select lives_ok($$select public.admin_save_prices(
  '[{"title": "Вежди", "items": [{"name": "PhiBrows микроблейдинг", "price": "249 €"}]}]')$$,
  'the price list saves');
select lives_ok($$select public.admin_save_about(
  '{"quote": "Цитат", "intro": "Текст", "points": [{"title": "Опит", "text": "4 години"}]}')$$,
  '"Коя съм аз" saves');
select lives_ok($$select public.admin_save_faq(
  '[{"question": "Боли ли?", "answer": "Почти не."}]')$$,
  'the FAQ saves');
reset role;

select is((select jsonb_array_length(public.site_content() -> 'prices')), 1,
  'the saved price list replaced the old one');

select * from finish();
rollback;
