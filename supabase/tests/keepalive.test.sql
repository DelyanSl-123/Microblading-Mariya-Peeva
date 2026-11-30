-- pgTAP tests, run with `supabase test db` (locally and in CI).
begin;
select plan(5);

select has_function('public', 'keepalive', 'keepalive() exists');
select function_returns('public', 'keepalive', 'timestamp with time zone', 'keepalive() returns timestamptz');
select ok(public.keepalive() is not null, 'keepalive() returns the server time');

-- The public API roles can call the probe...
select function_privs_are('public', 'keepalive', array[]::text[], 'anon', array['EXECUTE'],
  'anon may execute keepalive()');

-- ...but functions created later in `public` are not executable by anon unless granted.
create function public.__tmp_not_granted() returns int language sql as $$ select 1 $$;
select function_privs_are('public', '__tmp_not_granted', array[]::text[], 'anon', array[]::text[],
  'new functions are not executable by anon by default');

select * from finish();
rollback;
