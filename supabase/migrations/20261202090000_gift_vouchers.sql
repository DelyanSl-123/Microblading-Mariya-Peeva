-- Gift vouchers bought online (Stripe Checkout) and redeemed in the studio.
--
-- Security model
--   * The table is closed to the Data API roles (RLS on, no policies, no grants): nobody reads
--     or writes it directly from the browser.
--   * A voucher is created and marked paid ONLY by the Edge Functions (service_role):
--     voucher-checkout creates it before the payment, stripe-webhook marks it paid after Stripe
--     confirms the payment with a signed webhook. A visitor can never mark a voucher as paid.
--   * Anyone holding the secret link (view_token, a random UUID) sees that one voucher; the
--     code is shown only once it is paid. The code itself is not a lookup key for visitors.
--   * Only the admin lists vouchers and marks them as used.

create type public.voucher_status as enum ('pending', 'paid', 'redeemed', 'cancelled');

create table public.gift_vouchers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique
    constraint gift_vouchers_code_format
      check (code ~ '^MP-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}$'),
  view_token uuid not null unique default gen_random_uuid(),
  amount_cents int not null
    constraint gift_vouchers_amount check (amount_cents between 2000 and 50000
                                           and amount_cents % 100 = 0),
  currency text not null default 'eur' constraint gift_vouchers_currency check (currency = 'eur'),
  buyer_name text not null
    constraint gift_vouchers_buyer_name check (char_length(buyer_name) between 2 and 80),
  buyer_email text not null
    constraint gift_vouchers_buyer_email check (char_length(buyer_email) <= 254
                                                and buyer_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'),
  recipient_name text not null
    constraint gift_vouchers_recipient check (char_length(recipient_name) between 1 and 60),
  message text not null default ''
    constraint gift_vouchers_message check (char_length(message) <= 300),
  status public.voucher_status not null default 'pending',
  stripe_session_id text unique,
  stripe_payment_intent text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  expires_at timestamptz,
  redeemed_at timestamptz,
  redeemed_note text not null default ''
    constraint gift_vouchers_redeemed_note check (char_length(redeemed_note) <= 200),
  constraint gift_vouchers_paid_fields check (
    (status in ('paid', 'redeemed')) = (paid_at is not null and expires_at is not null)),
  constraint gift_vouchers_redeemed_fields check ((status = 'redeemed') = (redeemed_at is not null))
);

comment on table public.gift_vouchers is
  'Gift vouchers. Written only by Edge Functions (service_role) and admin functions.';
comment on column public.gift_vouchers.view_token is
  'Secret part of the voucher link (voucher.html?t=…). Not the code.';

create index gift_vouchers_created_idx on public.gift_vouchers (created_at desc);
create index gift_vouchers_email_idx on public.gift_vouchers (lower(buyer_email), created_at);

alter table public.gift_vouchers enable row level security;
revoke all on table public.gift_vouchers from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Edge Functions (service_role only)
-- ---------------------------------------------------------------------------------------------

-- Creates an unpaid voucher before the visitor is sent to Stripe. Light abuse protection:
-- at most 5 started purchases per e-mail per hour and 60 overall per hour. Unpaid vouchers
-- older than 7 days are deleted (no reason to keep personal data of abandoned purchases).
create function public.voucher_create(
  p_code text,
  p_amount_cents int,
  p_buyer_name text,
  p_buyer_email text,
  p_recipient_name text,
  p_message text
)
returns table (id uuid, view_token uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.gift_vouchers v
   where v.status in ('pending', 'cancelled') and v.paid_at is null
     and v.created_at < now() - interval '7 days';

  if (select count(*) from public.gift_vouchers v
       where lower(v.buyer_email) = lower(p_buyer_email)
         and v.created_at > now() - interval '1 hour') >= 5
     or (select count(*) from public.gift_vouchers v
          where v.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too_many_requests' using errcode = 'P0001';
  end if;

  return query
  insert into public.gift_vouchers as v
    (code, amount_cents, buyer_name, buyer_email, recipient_name, message)
  values (p_code, p_amount_cents, btrim(p_buyer_name), lower(btrim(p_buyer_email)),
          btrim(p_recipient_name), btrim(coalesce(p_message, '')))
  returning v.id, v.view_token;
end;
$$;

revoke all on function public.voucher_create(text, int, text, text, text, text) from public;
grant execute on function public.voucher_create(text, int, text, text, text, text) to service_role;

create function public.voucher_attach_session(p_id uuid, p_session_id text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.gift_vouchers
     set stripe_session_id = p_session_id
   where id = p_id and status = 'pending' and stripe_session_id is null;
$$;

revoke all on function public.voucher_attach_session(uuid, text) from public;
grant execute on function public.voucher_attach_session(uuid, text) to service_role;

-- Called by the signed Stripe webhook. Idempotent (Stripe may deliver an event more than once).
-- The paid amount and currency must match the voucher. Returns true when the voucher is paid.
create function public.voucher_mark_paid(
  p_voucher_id uuid,
  p_session_id text,
  p_amount_cents int,
  p_currency text,
  p_payment_intent text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v public.gift_vouchers;
begin
  select * into v from public.gift_vouchers g where g.id = p_voucher_id for update;
  if not found then
    raise exception 'voucher_not_found' using errcode = 'P0002';
  end if;
  if v.stripe_session_id is not null and v.stripe_session_id <> p_session_id then
    raise exception 'session_mismatch' using errcode = 'P0001';
  end if;
  if v.status in ('paid', 'redeemed') then
    return true;
  end if;
  if p_amount_cents is distinct from v.amount_cents or lower(p_currency) <> v.currency then
    raise exception 'amount_mismatch' using errcode = 'P0001';
  end if;

  update public.gift_vouchers
     set status = 'paid',
         stripe_session_id = p_session_id,
         stripe_payment_intent = p_payment_intent,
         paid_at = now(),
         expires_at = now() + interval '12 months'
   where id = v.id;
  return true;
end;
$$;

revoke all on function public.voucher_mark_paid(uuid, text, int, text, text) from public;
grant execute on function public.voucher_mark_paid(uuid, text, int, text, text) to service_role;

-- Checkout expired or the payment failed: the unpaid voucher is cancelled.
create function public.voucher_cancel_pending(p_session_id text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.gift_vouchers
     set status = 'cancelled'
   where stripe_session_id = p_session_id and status = 'pending';
$$;

revoke all on function public.voucher_cancel_pending(text) from public;
grant execute on function public.voucher_cancel_pending(text) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Visitor: the voucher page behind the secret link
-- ---------------------------------------------------------------------------------------------

-- One voucher by its secret link. The code is returned only for a paid / used voucher; an
-- unknown token returns no row.
create function public.voucher_public(p_token uuid)
returns table (
  status public.voucher_status,
  code text,
  amount_cents int,
  recipient_name text,
  message text,
  buyer_name text,
  paid_at timestamptz,
  expires_at timestamptz,
  redeemed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.status,
         case when v.status in ('paid', 'redeemed') then v.code end,
         v.amount_cents, v.recipient_name, v.message,
         split_part(v.buyer_name, ' ', 1),
         v.paid_at, v.expires_at, v.redeemed_at
  from public.gift_vouchers v
  where v.view_token = p_token;
$$;

revoke all on function public.voucher_public(uuid) from public;
grant execute on function public.voucher_public(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin: list vouchers, mark one as used
-- ---------------------------------------------------------------------------------------------

create function public.admin_vouchers()
returns table (
  id uuid,
  code text,
  view_token uuid,
  amount_cents int,
  status public.voucher_status,
  recipient_name text,
  message text,
  buyer_name text,
  buyer_email text,
  created_at timestamptz,
  paid_at timestamptz,
  expires_at timestamptz,
  redeemed_at timestamptz,
  redeemed_note text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  -- Abandoned checkouts are noise for the studio: only paid / used ones are listed.
  return query
  select v.id, v.code, v.view_token, v.amount_cents, v.status, v.recipient_name, v.message,
         v.buyer_name, v.buyer_email, v.created_at, v.paid_at, v.expires_at, v.redeemed_at,
         v.redeemed_note
  from public.gift_vouchers v
  where v.status in ('paid', 'redeemed')
  order by (v.status = 'paid') desc, v.paid_at desc;
end;
$$;

revoke all on function public.admin_vouchers() from public;
grant execute on function public.admin_vouchers() to authenticated;

create function public.admin_redeem_voucher(p_code text, p_note text default '')
returns public.gift_vouchers
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v public.gift_vouchers;
begin
  perform public.assert_admin();
  if char_length(coalesce(p_note, '')) > 200 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select * into v from public.gift_vouchers g
   where g.code = upper(btrim(p_code)) and g.status in ('paid', 'redeemed')
   for update;
  if not found then
    raise exception 'voucher_not_found' using errcode = 'P0002';
  end if;
  if v.status = 'redeemed' then
    raise exception 'voucher_already_redeemed' using errcode = 'P0001';
  end if;
  if v.expires_at < now() then
    raise exception 'voucher_expired' using errcode = 'P0001';
  end if;

  update public.gift_vouchers
     set status = 'redeemed', redeemed_at = now(), redeemed_note = btrim(coalesce(p_note, ''))
   where id = v.id
  returning * into v;
  return v;
end;
$$;

comment on function public.admin_redeem_voucher(text, text) is
  'Admin marks a paid, unexpired voucher as used in the studio (cannot be undone here).';
revoke all on function public.admin_redeem_voucher(text, text) from public;
grant execute on function public.admin_redeem_voucher(text, text) to authenticated;
