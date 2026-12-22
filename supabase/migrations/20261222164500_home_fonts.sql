-- Fonts of the home page, chosen by the admin (Delyan, 2026-12-22).
--
-- * home_content.fonts: {"slogan" | "titles" | "accents" | "text": {"font": "...", "size": "..."}}.
--   Null = the site's own fonts. The column stays nullable, so an older entry of the change
--   history (saved before the column existed) can still be put back.
-- * The list of fonts lives in the site code (frontend/src/lib/home-fonts.ts), which ignores a
--   name it does not know. Here only the shape is checked, so a new font needs no migration.
-- * The change history covers it already: it keeps whole rows of home_content.

create function public.is_home_fonts(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) is distinct from 'object' then false
    else not exists (
      select 1 from jsonb_each(p) s
      where s.key not in ('slogan', 'titles', 'accents', 'text')
         or jsonb_typeof(s.value) <> 'object'
         or coalesce(s.value ->> 'font', '') !~ '^[a-z]{2,20}$'
         or coalesce(s.value ->> 'size', '') not in ('small', 'normal', 'big', 'huge')
         or s.value - 'font' - 'size' <> '{}'::jsonb)
  end;
$$;
comment on function public.is_home_fonts(jsonb) is
  'True for a valid font choice: known parts of the home page, each with a font and a size.';
revoke all on function public.is_home_fonts(jsonb) from public;

alter table public.home_content
  add column fonts jsonb check (fonts is null or public.is_home_fonts(fonts));

comment on column public.home_content.fonts is
  'Fonts and sizes of the home page (admin_save_fonts); null = the site''s own.';

-- site_content() also returns "fonts". The current definition is extended in place instead of
-- being repeated, so a field added to it by another migration is never dropped here.
do $$
declare
  v_old text := pg_get_functiondef('public.site_content()'::regprocedure);
  v_new text;
begin
  v_new := replace(v_old, '''heroLayout'', coalesce((',
    '''fonts'', coalesce((
      select h.fonts from public.home_content h where h.id = 1), ''{}''::jsonb),
    ''heroLayout'', coalesce((');
  if v_new = v_old then
    raise exception 'site_content() has no heroLayout to put the fonts next to';
  end if;
  execute v_new;
end;
$$;

-- p_fonts: the four parts of the home page, see is_home_fonts().
create function public.admin_save_fonts(p_fonts jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  if not public.is_home_fonts(p_fonts) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.home_content set fonts = p_fonts where id = 1;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;
comment on function public.admin_save_fonts(jsonb) is 'Admin only: fonts and sizes of the home page.';
revoke all on function public.admin_save_fonts(jsonb) from public;
grant execute on function public.admin_save_fonts(jsonb) to authenticated;
