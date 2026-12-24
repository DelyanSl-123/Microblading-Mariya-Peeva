-- pgTAP: history of the site content (content_history, admin_list_history, admin_history_entry,
-- admin_restore_history).
begin;
select plan(28);

insert into auth.users (id, email, raw_user_meta_data) values
  ('55555555-5555-5555-5555-555555555555', 'maria@test.bg', '{"full_name": "Мария"}'),
  ('66666666-6666-6666-6666-666666666666', 'client@test.bg', '{"full_name": "Клиент"}');
select public.set_user_role('maria@test.bg', 'admin');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
$$;

-- Saves run with pg_safeupdate on Supabase; load it where the server has it.
do $$
begin
  load 'safeupdate';
exception when others then
  raise notice 'safeupdate is not installed here';
end;
$$;

-- ---------------------------------------------------------------- access
select table_privs_are('public', 'content_history', 'anon', array[]::text[],
  'visitors cannot read the history');
select table_privs_are('public', 'content_history', 'authenticated', array[]::text[],
  'signed-in users cannot read the history table directly');
select function_privs_are('public', 'admin_list_history', array['text', 'bigint', 'integer'],
  'anon', array[]::text[], 'a visitor cannot list the history');
select function_privs_are('public', 'admin_restore_history', array['bigint'], 'anon',
  array[]::text[], 'a visitor cannot restore');

select pg_temp.login('66666666-6666-6666-6666-666666666666');
select throws_ok($$select public.admin_list_history()$$, '42501', null,
  'a client cannot list the history');
select throws_ok($$select public.admin_restore_history(1)$$, '42501', null,
  'a client cannot restore');
reset role;

-- ---------------------------------------------------------------- a save is recorded
create temp table faq_before as select question, answer, position from public.faq_items;

select pg_temp.login('55555555-5555-5555-5555-555555555555');
select lives_ok($$select public.admin_save_faq('[{"question": "Боли ли?", "answer": "Почти не."}]')$$,
  'admin saves the FAQ');
reset role;

select is((select count(*)::int from public.content_history where section = 'faq'), 1,
  'one save is one history entry, although it deleted and inserted rows');
select is((select changed_by_email from public.content_history where section = 'faq'),
  'maria@test.bg', 'the entry says who saved');
select is((select jsonb_array_length(snapshot -> 'faq_items') from public.content_history
           where section = 'faq'),
  (select count(*)::int from faq_before), 'the entry keeps the questions as they were before');

select pg_temp.login('55555555-5555-5555-5555-555555555555');
select is(public.admin_list_history() #>> '{0,section}', 'faq', 'the admin sees the change');
select is(public.admin_list_history() #>> '{0,by}', 'maria@test.bg', 'with who made it');
select is((public.admin_history_entry((public.admin_list_history() #>> '{0,id}')::bigint)
           #>> '{after,faq_items,0,question}'), 'Боли ли?', 'the entry shows the state after it');

-- saving the same again changes nothing and is not listed
select lives_ok($$select public.admin_save_faq('[{"question": "Боли ли?", "answer": "Почти не."}]')$$,
  'admin saves the same FAQ again');
select is(jsonb_array_length(public.admin_list_history('faq')), 1,
  'a save that changed nothing is not listed');

-- ---------------------------------------------------------------- restore
-- (the ids are read as postgres: the admin role may not read the table)
reset role;
select set_config('test.id', (select min(id) from public.content_history where section = 'faq')::text, true);
select pg_temp.login('55555555-5555-5555-5555-555555555555');
select lives_ok($$select public.admin_restore_history(current_setting('test.id')::bigint)$$,
  'admin puts the FAQ back as it was before the change');
select is(jsonb_array_length(public.admin_list_history('faq')), 2,
  'the restore is in the history too, so it can be undone');
reset role;
select is((select count(*)::int from public.faq_items),
  (select count(*)::int from faq_before), 'the old questions are back');
select is(public.site_content() #>> '{faq,0,question}',
  (select question from faq_before order by position limit 1), 'in their old order');

-- procedures: text, photos and blocks come back
select pg_temp.login('55555555-5555-5555-5555-555555555555');
select lives_ok($$select public.admin_save_procedures('[{"name": "Hairstroke", "category": "brows", "details": "Машинна техника", "photos": ["uploads/0123456789abcdef0123456789abcdef"], "blocks": [{"title": "Трайност", "text": "1–2 години"}]}]')$$,
  'admin saves a procedure with text, a photo and a block');
select lives_ok($$select public.admin_save_procedures('[{"name": "Hairstroke", "category": "brows"}]')$$,
  'then saves it empty');
reset role;
select set_config('test.id', (select max(id) from public.content_history where section = 'procedures')::text, true);
select pg_temp.login('55555555-5555-5555-5555-555555555555');
select lives_ok($$select public.admin_restore_history(current_setting('test.id')::bigint)$$,
  'admin undoes the last change of the procedures');
select is(public.site_content() -> 'procedures',
  '[{"name": "Hairstroke", "category": "brows", "bold": false, "details": "Машинна техника",
     "cover": null, "photos": ["uploads/0123456789abcdef0123456789abcdef"],
     "blocks": [{"title": "Трайност", "text": "1–2 години"}],
     "pageTitle": "", "price": "", "duration": "", "lasting": "",
     "slug": "", "sectionOf": [], "photoAlts": {}}]'::jsonb,
  'the text, the photo and the block are back');

-- prices: groups and their rows
select lives_ok($$select public.admin_save_prices('[{"title": "Само", "items": [{"name": "Едно", "price": "1 €"}]}]')$$,
  'admin replaces the price list');
reset role;
select set_config('test.id', (select max(id) from public.content_history where section = 'prices')::text, true);
select pg_temp.login('55555555-5555-5555-5555-555555555555');
select lives_ok($$select public.admin_restore_history(current_setting('test.id')::bigint)$$,
  'admin puts the price list back');
reset role;
select is(jsonb_array_length(public.site_content() -> 'prices'), 3,
  'all price groups are back with their rows');

-- ---------------------------------------------------------------- changes outside the admin
select set_config('request.jwt.claims', '', true);
update public.about_content set quote = 'От SQL редактора' where id = 1;
select ok((select changed_by is null from public.content_history
           where section = 'about' order by id desc limit 1),
  'a change outside the admin is recorded without a user');

-- only the newest 100 entries of a section are kept
insert into public.content_history (section, snapshot, changed_at)
select 'reviews', '{}'::jsonb, now() - make_interval(secs => g) from generate_series(1, 120) g;
update public.site_reviews set text = text || '.' where id = (select min(id) from public.site_reviews);
select is((select count(*)::int from public.content_history where section = 'reviews'), 100,
  'only the newest 100 entries of a section are kept');

select * from finish();
rollback;
