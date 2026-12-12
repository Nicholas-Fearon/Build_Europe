-- Ticketing: tiers, orders, QR tickets, check-in, audit log, retention and data-subject tools.
-- Apply after schema.sql and production.sql. Safe to re-run: tables use IF NOT EXISTS and
-- functions use CREATE OR REPLACE. Nothing here deletes existing enquiries.
-- Every table has RLS enabled and no policies; only the server-side service role can use them.

create table if not exists public.ticket_tiers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  price_cents integer not null check (price_cents between 50 and 1000000),
  currency text not null default 'eur' check (currency in ('eur', 'gbp')),
  capacity integer not null check (capacity between 0 and 100000),
  max_per_order integer not null default 10 check (max_per_order between 1 and 20),
  sale_starts_at timestamptz,
  sale_ends_at timestamptz,
  active boolean not null default false,
  sort_order integer not null default 0,
  check (sale_ends_at is null or sale_starts_at is null or sale_ends_at > sale_starts_at)
);

create table if not exists public.ticket_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired', 'cancelled', 'refunded')),
  tier_id uuid not null references public.ticket_tiers(id),
  quantity integer not null check (quantity between 1 and 20),
  buyer_name text not null check (char_length(buyer_name) <= 100),
  buyer_email text not null check (char_length(buyer_email) <= 254),
  marketing_opt_in boolean not null default false,
  amount_total_cents integer not null check (amount_total_cents >= 0),
  currency text not null,
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text,
  expires_at timestamptz not null,
  paid_at timestamptz,
  anonymised_at timestamptz
);
create index if not exists ticket_orders_status_created_idx on public.ticket_orders(status, created_at);
create index if not exists ticket_orders_payment_intent_idx on public.ticket_orders(stripe_payment_intent_id);

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_id uuid not null references public.ticket_orders(id) on delete cascade,
  tier_id uuid not null references public.ticket_tiers(id),
  attendee_name text not null check (char_length(attendee_name) <= 100),
  attendee_email text not null check (char_length(attendee_email) <= 254),
  status text not null default 'reserved' check (status in ('reserved', 'issued', 'void')),
  -- Only a SHA-256 hash of the QR token is stored, so database access cannot forge tickets.
  qr_token_hash text unique check (qr_token_hash is null or qr_token_hash ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz,
  emailed_at timestamptz,
  checked_in_at timestamptz,
  checked_in_by text
);
create index if not exists tickets_tier_status_idx on public.tickets(tier_id, status);
create index if not exists tickets_order_idx on public.tickets(order_id);

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  admin_email text not null,
  action text not null check (char_length(action) <= 60),
  target text not null default '' check (char_length(target) <= 200),
  details jsonb not null default '{}'::jsonb
);
create index if not exists admin_audit_log_created_idx on public.admin_audit_log(created_at desc);

alter table public.ticket_tiers enable row level security;
alter table public.ticket_orders enable row level security;
alter table public.tickets enable row level security;
alter table public.admin_audit_log enable row level security;
revoke all on public.ticket_tiers, public.ticket_orders, public.tickets, public.admin_audit_log from anon, authenticated;
grant select, insert, update on public.ticket_tiers, public.ticket_orders, public.tickets to service_role;
grant select, insert on public.admin_audit_log to service_role;
grant delete on public.ticket_orders, public.event_submissions to service_role;

-- Abandoned checkouts release their reservations. Called before every capacity check.
create or replace function public.expire_stale_ticket_orders()
returns void language plpgsql security definer set search_path = public as $$
begin
  with stale as (
    update public.ticket_orders set status = 'expired'
    where status = 'pending' and expires_at < now()
    returning id
  )
  update public.tickets set status = 'void' where order_id in (select id from stale) and status = 'reserved';
end $$;

-- Public tier list with live availability (no personal data).
create or replace function public.public_ticket_tiers()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.expire_stale_ticket_orders();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'description', t.description, 'price_cents', t.price_cents,
      'currency', t.currency, 'max_per_order', t.max_per_order,
      'sale_starts_at', t.sale_starts_at, 'sale_ends_at', t.sale_ends_at,
      'remaining', greatest(t.capacity - (select count(*) from public.tickets k where k.tier_id = t.id and k.status in ('reserved', 'issued')), 0)
    ) order by t.sort_order, t.price_cents, t.name)
    from public.ticket_tiers t where t.active
  ), '[]'::jsonb);
end $$;

-- Atomically checks the sale window and capacity, then creates a pending order with reserved tickets.
-- The price always comes from the tier row, never from the browser.
create or replace function public.reserve_tickets(p_tier_id uuid, p_buyer_name text, p_buyer_email text, p_marketing boolean, p_attendees jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_tier public.ticket_tiers%rowtype;
  v_qty integer := jsonb_array_length(p_attendees);
  v_taken integer;
  v_order uuid;
begin
  perform public.expire_stale_ticket_orders();
  select * into v_tier from public.ticket_tiers where id = p_tier_id for update;
  if not found or not v_tier.active then raise exception 'TIER_UNAVAILABLE' using errcode = 'P0001'; end if;
  if (v_tier.sale_starts_at is not null and now() < v_tier.sale_starts_at) or (v_tier.sale_ends_at is not null and now() >= v_tier.sale_ends_at) then
    raise exception 'SALE_CLOSED' using errcode = 'P0001';
  end if;
  if v_qty < 1 or v_qty > v_tier.max_per_order then raise exception 'QUANTITY_INVALID' using errcode = 'P0001'; end if;
  select count(*) into v_taken from public.tickets where tier_id = p_tier_id and status in ('reserved', 'issued');
  if v_taken + v_qty > v_tier.capacity then raise exception 'SOLD_OUT' using errcode = 'P0001'; end if;
  insert into public.ticket_orders (tier_id, quantity, buyer_name, buyer_email, marketing_opt_in, amount_total_cents, currency, expires_at)
  values (p_tier_id, v_qty, p_buyer_name, p_buyer_email, coalesce(p_marketing, false), v_tier.price_cents * v_qty, v_tier.currency, now() + interval '35 minutes')
  returning id into v_order;
  insert into public.tickets (order_id, tier_id, attendee_name, attendee_email)
  select v_order, p_tier_id, a->>'name', a->>'email' from jsonb_array_elements(p_attendees) a;
  return jsonb_build_object('order_id', v_order, 'tier_name', v_tier.name, 'unit_amount', v_tier.price_cents, 'currency', v_tier.currency, 'quantity', v_qty, 'amount_total', v_tier.price_cents * v_qty);
end $$;

-- Marks an order paid exactly once and returns the tickets that still need a QR email.
-- A late payment for an order that had just expired is honoured: the customer has paid.
create or replace function public.mark_ticket_order_paid(p_order_id uuid, p_session_id text, p_payment_intent text, p_amount integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.ticket_orders%rowtype;
begin
  select * into v_order from public.ticket_orders where id = p_order_id for update;
  if not found or v_order.stripe_checkout_session_id is distinct from p_session_id then raise exception 'ORDER_MISMATCH' using errcode = 'P0001'; end if;
  if v_order.amount_total_cents <> p_amount then raise exception 'AMOUNT_MISMATCH' using errcode = 'P0001'; end if;
  if v_order.status in ('pending', 'expired', 'cancelled') then
    update public.ticket_orders set status = 'paid', paid_at = now(), stripe_payment_intent_id = p_payment_intent where id = p_order_id;
    update public.tickets set status = 'reserved' where order_id = p_order_id and status = 'void' and qr_token_hash is null;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'attendee_name', k.attendee_name, 'attendee_email', k.attendee_email, 'tier_name', t.name, 'order_id', k.order_id) order by k.created_at, k.id)
    from public.tickets k join public.ticket_tiers t on t.id = k.tier_id
    join public.ticket_orders o on o.id = k.order_id
    where k.order_id = p_order_id and o.status = 'paid' and k.status in ('reserved', 'issued') and k.emailed_at is null), '[]'::jsonb);
end $$;

-- Issues (or re-issues) a ticket with a new token hash. Re-issuing invalidates any older QR code.
create or replace function public.issue_ticket(p_ticket_id uuid, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_row jsonb;
begin
  update public.tickets k set status = 'issued', qr_token_hash = p_token_hash, issued_at = coalesce(k.issued_at, now()), emailed_at = null
  from public.ticket_orders o
  where k.id = p_ticket_id and o.id = k.order_id and o.status = 'paid' and k.status in ('reserved', 'issued')
  returning jsonb_build_object('id', k.id, 'attendee_name', k.attendee_name, 'attendee_email', k.attendee_email, 'order_id', k.order_id,
    'tier_name', (select name from public.ticket_tiers where id = k.tier_id)) into v_row;
  if v_row is null then raise exception 'TICKET_NOT_ISSUABLE' using errcode = 'P0001'; end if;
  return v_row;
end $$;

create or replace function public.mark_ticket_emailed(p_ticket_id uuid, p_token_hash text)
returns void language sql security definer set search_path = public as $$
  update public.tickets set emailed_at = now() where id = p_ticket_id and qr_token_hash = p_token_hash;
$$;

create or replace function public.close_ticket_order(p_session_id text, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_status not in ('expired', 'cancelled') then raise exception 'STATUS_INVALID' using errcode = 'P0001'; end if;
  update public.ticket_orders set status = p_status where stripe_checkout_session_id = p_session_id and status = 'pending' returning id into v_id;
  if v_id is not null then update public.tickets set status = 'void' where order_id = v_id and status = 'reserved'; end if;
end $$;

create or replace function public.refund_ticket_order(p_payment_intent text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  update public.ticket_orders set status = 'refunded' where stripe_payment_intent_id = p_payment_intent and status = 'paid' returning id into v_id;
  if v_id is not null then update public.tickets set status = 'void' where order_id = v_id; end if;
end $$;

-- Looks up a ticket by token hash for the attendee's own ticket page.
create or replace function public.ticket_by_token(p_token_hash text)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('id', k.id, 'attendee_name', k.attendee_name, 'tier_name', t.name, 'status', k.status, 'checked_in_at', k.checked_in_at, 'order_id', k.order_id)
  from public.tickets k join public.ticket_tiers t on t.id = k.tier_id
  where k.qr_token_hash = p_token_hash and k.status = 'issued';
$$;

-- Atomic door check-in: a ticket can be admitted once.
create or replace function public.check_in_ticket(p_token_hash text, p_ticket_id uuid, p_admin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ticket public.tickets%rowtype; v_tier text;
begin
  if p_token_hash is not null then select * into v_ticket from public.tickets where qr_token_hash = p_token_hash for update;
  else select * into v_ticket from public.tickets where id = p_ticket_id for update; end if;
  if not found then return jsonb_build_object('result', 'invalid'); end if;
  select name into v_tier from public.ticket_tiers where id = v_ticket.tier_id;
  if v_ticket.status <> 'issued' then return jsonb_build_object('result', 'void', 'attendee_name', v_ticket.attendee_name, 'tier_name', v_tier); end if;
  if v_ticket.checked_in_at is not null then
    return jsonb_build_object('result', 'already', 'attendee_name', v_ticket.attendee_name, 'tier_name', v_tier, 'checked_in_at', v_ticket.checked_in_at, 'id', v_ticket.id);
  end if;
  update public.tickets set checked_in_at = now(), checked_in_by = p_admin where id = v_ticket.id;
  insert into public.admin_audit_log (admin_email, action, target) values (p_admin, 'ticket.check_in', v_ticket.id::text);
  return jsonb_build_object('result', 'ok', 'attendee_name', v_ticket.attendee_name, 'tier_name', v_tier, 'id', v_ticket.id);
end $$;

-- Admin overview: tiers with sales figures.
create or replace function public.admin_ticket_tiers()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.expire_stale_ticket_orders();
  return coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object(
      'issued', (select count(*) from public.tickets k where k.tier_id = t.id and k.status = 'issued'),
      'reserved', (select count(*) from public.tickets k where k.tier_id = t.id and k.status = 'reserved'),
      'checked_in', (select count(*) from public.tickets k where k.tier_id = t.id and k.status = 'issued' and k.checked_in_at is not null),
      'revenue_cents', (select coalesce(sum(o.amount_total_cents), 0) from public.ticket_orders o where o.tier_id = t.id and o.status = 'paid'))
    order by t.sort_order, t.price_cents, t.name) from public.ticket_tiers t), '[]'::jsonb);
end $$;

-- Admin ticket search with pagination.
create or replace function public.admin_tickets_page(p_search text default '', p_page integer default 1, p_page_size integer default 25)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_size integer := least(greatest(coalesce(p_page_size, 25), 1), 100); v_page integer := greatest(coalesce(p_page, 1), 1);
  v_search text := nullif(trim(coalesce(p_search, '')), ''); v_total integer; v_records jsonb;
begin
  select count(*) into v_total from public.tickets k join public.ticket_orders o on o.id = k.order_id
  where o.status <> 'pending' and (v_search is null or k.attendee_name ilike '%' || v_search || '%' or k.attendee_email ilike '%' || v_search || '%' or o.buyer_email ilike '%' || v_search || '%' or k.id::text = v_search or o.id::text = v_search);
  select coalesce(jsonb_agg(r order by r->>'created_at' desc), '[]'::jsonb) into v_records from (
    select jsonb_build_object('id', k.id, 'created_at', k.created_at, 'attendee_name', k.attendee_name, 'attendee_email', k.attendee_email,
      'status', k.status, 'checked_in_at', k.checked_in_at, 'emailed_at', k.emailed_at, 'tier_name', t.name,
      'order_id', o.id, 'order_status', o.status, 'buyer_name', o.buyer_name, 'buyer_email', o.buyer_email, 'marketing_opt_in', o.marketing_opt_in) r
    from public.tickets k join public.ticket_orders o on o.id = k.order_id join public.ticket_tiers t on t.id = k.tier_id
    where o.status <> 'pending' and (v_search is null or k.attendee_name ilike '%' || v_search || '%' or k.attendee_email ilike '%' || v_search || '%' or o.buyer_email ilike '%' || v_search || '%' or k.id::text = v_search or o.id::text = v_search)
    order by k.created_at desc, k.id limit v_size offset (v_page - 1) * v_size) entries;
  return jsonb_build_object('records', v_records, 'total', v_total, 'page', v_page, 'pages', greatest(ceil(v_total::numeric / v_size)::integer, 1));
end $$;

-- Data-subject access: everything held about one email address.
create or replace function public.admin_person_export(p_email text)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'email', lower(trim(p_email)),
    'enquiries', coalesce((select jsonb_agg(to_jsonb(s)) from public.event_submissions s where lower(s.email) = lower(trim(p_email))), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) - 'stripe_checkout_session_id') from public.ticket_orders o where lower(o.buyer_email) = lower(trim(p_email))), '[]'::jsonb),
    'tickets', coalesce((select jsonb_agg(to_jsonb(k) - 'qr_token_hash') from public.tickets k where lower(k.attendee_email) = lower(trim(p_email))), '[]'::jsonb));
$$;

-- Data-subject erasure: deletes enquiries and anonymises ticketing records. Financial order
-- data (amount, currency, Stripe references, dates) is kept for statutory accounting.
create or replace function public.admin_person_erase(p_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(p_email)); v_enquiries integer; v_orders integer; v_tickets integer;
begin
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'EMAIL_INVALID' using errcode = 'P0001'; end if;
  delete from public.event_submissions where lower(email) = v_email; get diagnostics v_enquiries = row_count;
  update public.ticket_orders set buyer_name = 'Erased', buyer_email = 'erased@invalid', marketing_opt_in = false, anonymised_at = now() where lower(buyer_email) = v_email; get diagnostics v_orders = row_count;
  update public.tickets set attendee_name = 'Erased', attendee_email = 'erased@invalid' where lower(attendee_email) = v_email; get diagnostics v_tickets = row_count;
  return jsonb_build_object('enquiries_deleted', v_enquiries, 'orders_anonymised', v_orders, 'tickets_anonymised', v_tickets);
end $$;

-- Retention: abandoned checkouts are deleted after 30 days. When p_event_cutoff is given (event end
-- plus the retention period has passed), all attendee and buyer personal data is anonymised.
create or replace function public.purge_ticket_data(p_event_cutoff_passed boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_abandoned integer; v_orders integer := 0; v_tickets integer := 0;
begin
  perform public.expire_stale_ticket_orders();
  delete from public.ticket_orders where status in ('expired', 'cancelled') and created_at < now() - interval '30 days'; get diagnostics v_abandoned = row_count;
  if p_event_cutoff_passed then
    update public.ticket_orders set buyer_name = 'Anonymised', buyer_email = 'anonymised@invalid', marketing_opt_in = false, anonymised_at = now() where anonymised_at is null; get diagnostics v_orders = row_count;
    update public.tickets set attendee_name = 'Anonymised', attendee_email = 'anonymised@invalid', qr_token_hash = null, checked_in_by = null where attendee_email <> 'anonymised@invalid'; get diagnostics v_tickets = row_count;
    delete from public.admin_audit_log where created_at < now() - interval '24 months';
  end if;
  return jsonb_build_object('abandoned_deleted', v_abandoned, 'orders_anonymised', v_orders, 'tickets_anonymised', v_tickets);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.expire_stale_ticket_orders()', 'public.public_ticket_tiers()',
    'public.reserve_tickets(uuid,text,text,boolean,jsonb)', 'public.mark_ticket_order_paid(uuid,text,text,integer)',
    'public.issue_ticket(uuid,text)', 'public.mark_ticket_emailed(uuid,text)', 'public.close_ticket_order(text,text)',
    'public.refund_ticket_order(text)', 'public.ticket_by_token(text)', 'public.check_in_ticket(text,uuid,text)',
    'public.admin_ticket_tiers()', 'public.admin_tickets_page(text,integer,integer)',
    'public.admin_person_export(text)', 'public.admin_person_erase(text)', 'public.purge_ticket_data(boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
