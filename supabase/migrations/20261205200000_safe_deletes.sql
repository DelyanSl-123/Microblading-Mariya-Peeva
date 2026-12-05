-- Supabase loads the pg_safeupdate module for API (PostgREST) sessions: a DELETE or UPDATE
-- without a WHERE clause is rejected ("DELETE requires a WHERE clause", 21000), also inside
-- functions. admin_save_prices/about/faq replaced their rows with a bare "delete from …", so
-- saving the price list, "Коя съм аз" and the FAQ failed on the live site. Same bodies as in
-- 20261205120000_site_content.sql, only "where true" added (as admin_save_reviews already has).

create or replace function public.admin_save_prices(p_groups jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g record;
  i record;
  v_group bigint;
begin
  perform public.assert_admin();
  if p_groups is null or jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) > 20 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  delete from public.price_groups where true;
  for g in select value, ordinality from jsonb_array_elements(p_groups) with ordinality loop
    if jsonb_typeof(g.value) <> 'object' or jsonb_typeof(g.value -> 'items') <> 'array'
       or jsonb_array_length(g.value -> 'items') not between 1 and 40 then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    insert into public.price_groups (title, position)
    values (public.content_text(g.value ->> 'title', 1, 80, false), g.ordinality)
    returning id into v_group;
    for i in select value, ordinality from jsonb_array_elements(g.value -> 'items') with ordinality loop
      if jsonb_typeof(i.value) <> 'object' then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      insert into public.price_items (group_id, name, price, position)
      values (v_group,
              public.content_text(i.value ->> 'name', 1, 160, false),
              public.content_text(i.value ->> 'price', 1, 30, false),
              i.ordinality);
    end loop;
  end loop;
end;
$$;

-- p_about: {"quote": "...", "intro": "...", "points": [{"title": "...", "text": "..."}]}
-- At most 6 points.
create or replace function public.admin_save_about(p_about jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b record;
begin
  perform public.assert_admin();
  if p_about is null or jsonb_typeof(p_about) <> 'object'
     or jsonb_typeof(p_about -> 'points') <> 'array'
     or jsonb_array_length(p_about -> 'points') > 6 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  insert into public.about_content (id, quote, intro)
  values (1, public.content_text(p_about ->> 'quote', 0, 300, false),
             public.content_text(p_about ->> 'intro', 0, 1500, true))
  on conflict (id) do update set quote = excluded.quote, intro = excluded.intro;
  delete from public.about_points where true;
  for b in select value, ordinality from jsonb_array_elements(p_about -> 'points') with ordinality loop
    if jsonb_typeof(b.value) <> 'object' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    insert into public.about_points (title, text, position)
    values (public.content_text(b.value ->> 'title', 1, 80, false),
            public.content_text(b.value ->> 'text', 0, 200, false),
            b.ordinality);
  end loop;
end;
$$;

-- p_items: [{"question": "...", "answer": "..."}, ...] – at most 30.
create or replace function public.admin_save_faq(p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f record;
begin
  perform public.assert_admin();
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 30 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  delete from public.faq_items where true;
  for f in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if jsonb_typeof(f.value) <> 'object' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    insert into public.faq_items (question, answer, position)
    values (public.content_text(f.value ->> 'question', 3, 200, false),
            public.content_text(f.value ->> 'answer', 3, 2000, true),
            f.ordinality);
  end loop;
end;
$$;
