-- The home page section "Четири стъпки до перфектните вежди" (key 'process') is removed
-- (Delyan, 2026-12-05). The admin's stored order and titles drop the key, and the order check
-- now expects the remaining seven sections.

alter table public.home_content drop constraint home_content_section_order_check;

update public.home_content
set section_order = array_remove(section_order, 'process'),
    section_titles = section_titles - 'process';

create or replace function public.home_section_keys()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['results', 'reviews', 'marquee', 'services', 'about', 'faq', 'booking'];
$$;

alter table public.home_content
  add constraint home_content_section_order_check check (public.is_section_order(section_order));
