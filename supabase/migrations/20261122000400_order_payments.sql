-- ============================================================================
-- RADIUS — 20261122000400: dine-in order payments (Razorpay)
-- ============================================================================
-- Provider: Razorpay (India-first: UPI, cards, netbanking, wallets).
--
-- Why the payment engine lives in Postgres:
--   The customer app is an Expo client with only the publishable Supabase key.
--   Creating a gateway order needs the merchant key secret, and confirming a
--   payment needs signature + server-side verification, so both must happen
--   somewhere the client cannot reach. This project has no Node server and no
--   deployable edge runtime, so the trusted surface is the database:
--     * secrets live in Supabase Vault (preferred) or a locked-down
--       private.payment_gateway row that no API role can read or write;
--     * outbound gateway calls go through pg_net, so no secret ever reaches
--       the app bundle or a request the client can tamper with;
--     * every mutation is a SECURITY DEFINER RPC that re-derives the amount
--       from public.food_orders and verifies gateway signatures with HMAC.
--
-- Payment lifecycle (per attempt, public.order_payments.state):
--   created          -> payment link requested from the gateway
--   awaiting_payment -> link exists, customer sent to the hosted page
--   verifying        -> customer returned with a signed callback; server is
--                       asking the gateway to confirm the capture
--   paid             -> verified capture whose amount matches the order total
--   failed / cancelled / expired
--   needs_review     -> gateway reports something the engine will not accept
--                       (amount mismatch, duplicate capture); a human decides
--
-- Order-level payment state (public.food_orders.payment_status) only becomes
-- 'paid' after a verified capture. Client-side "success" is never trusted: the
-- signed callback is re-checked against the gateway, and webhooks are the
-- authoritative source when the app is closed.
--
-- Idempotency:
--   * (order_id, client_token)   — a retried "pay" tap returns the same attempt
--   * a recent open attempt is reused for the same order (no double charge)
--   * order_payments.provider_payment_id is unique — one charge maps to one row
--   * payment_events.event_key is unique — duplicate webhook delivery is a no-op
--   * refunds are unique per payment attempt
--
-- Depends on: 20261122000300_food_orders.sql
-- ============================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
-- pg_net installs its own `net` schema and its functions are addressed as
-- net.http_get / net.http_post. Do not pre-create the schema or pass one here.
create extension if not exists pg_net;

-- ---------------------------------------------------------------------------
-- 1. Gateway configuration (server-only; never readable through PostgREST)
-- ---------------------------------------------------------------------------
create table private.payment_gateway (
  id smallint primary key default 1 check (id = 1),
  provider text not null default 'razorpay',
  enabled boolean not null default false,
  key_id text,
  key_secret text,
  webhook_secret text,
  callback_url text not null default 'radius://payment/callback',
  link_ttl_seconds integer not null default 900
    check (link_ttl_seconds between 120 and 86400),
  updated_at timestamptz not null default now()
);

insert into private.payment_gateway (id) values (1);

comment on table private.payment_gateway is
  'Razorpay merchant configuration. No API role has any privilege on this table; only SECURITY DEFINER functions in this migration read it. Prefer Supabase Vault (razorpay_key_id / razorpay_key_secret / razorpay_webhook_secret) so secrets are not stored in a plain column.';

alter table private.payment_gateway enable row level security;
revoke all on table private.payment_gateway from public, anon, authenticated;

create trigger payment_gateway_set_updated_at
  before update on private.payment_gateway
  for each row execute function private.set_updated_at();

-- Vault first, then the locked-down row. Vault is the documented place for
-- real merchant secrets; the row is a staging/bootstrap fallback.
create or replace function private.payment_gateway_secret(p_field text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_value text;
begin
  if p_field not in ('key_id', 'key_secret', 'webhook_secret') then
    raise exception 'Unknown gateway field';
  end if;

  if to_regclass('vault.decrypted_secrets') is not null then
    begin
      execute 'select decrypted_secret from vault.decrypted_secrets where name = $1'
        into v_value
        using 'razorpay_' || p_field;
    exception when others then
      v_value := null;
    end;
    if v_value is not null and btrim(v_value) <> '' then
      return v_value;
    end if;
  end if;

  execute format(
    'select %I from private.payment_gateway where id = 1 and enabled', p_field
  ) into v_value;

  return nullif(btrim(coalesce(v_value, '')), '');
end;
$$;

revoke all on function private.payment_gateway_secret(text) from public, anon, authenticated;

create or replace function private.payment_gateway_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select g.enabled and g.provider = 'razorpay' from private.payment_gateway g where g.id = 1),
    false
  )
  and private.payment_gateway_secret('key_id') is not null
  and private.payment_gateway_secret('key_secret') is not null;
$$;

revoke all on function private.payment_gateway_ready() from public, anon, authenticated;

create or replace function private.payment_callback_url()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif((select g.callback_url from private.payment_gateway g where g.id = 1), ''),
    'radius://payment/callback'
  );
$$;

revoke all on function private.payment_callback_url() from public, anon, authenticated;

create or replace function private.hmac_sha256_hex(p_payload text, p_secret text)
returns text
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_hex text;
begin
  begin
    execute '
      select encode(extensions.hmac(convert_to($1, ''UTF8''), convert_to($2, ''UTF8''), ''sha256''), ''hex'')'
      into v_hex using coalesce(p_payload, ''), coalesce(p_secret, '');
  exception when undefined_function or invalid_schema_name then
    execute '
      select encode(public.hmac(convert_to($1, ''UTF8''), convert_to($2, ''UTF8''), ''sha256''), ''hex'')'
      into v_hex using coalesce(p_payload, ''), coalesce(p_secret, '');
  end;
  return v_hex;
end;
$$;

revoke all on function private.hmac_sha256_hex(text, text) from public, anon, authenticated;

-- Length-independent comparison: both sides are hashed under a fixed key
-- before being compared, so the comparison does not leak the secret's length.
create or replace function private.secure_equals(p_left text, p_right text)
returns boolean
language sql
immutable
security definer
set search_path = ''
as $$
  select private.hmac_sha256_hex(lower(btrim(coalesce(p_left, ''))), 'radius-compare')
       = private.hmac_sha256_hex(lower(btrim(coalesce(p_right, ''))), 'radius-compare');
$$;

revoke all on function private.secure_equals(text, text) from public, anon, authenticated;

-- Base64 for the gateway's HTTP Basic header.
create or replace function private.basic_auth_header(p_key_id text, p_key_secret text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select 'Basic ' || encode(convert_to(p_key_id || ':' || p_key_secret, 'UTF8'), 'base64');
$$;

revoke all on function private.basic_auth_header(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. food_orders: payment columns
-- ---------------------------------------------------------------------------
alter table public.food_orders
  add column payment_status public.payment_status not null default 'unpaid',
  add column payment_method public.payment_method,
  add column payment_reference text,
  add column paid_at timestamptz,
  add column refund_status public.refund_status not null default 'none',
  add column refunded_amount numeric(12, 2) not null default 0;

comment on column public.food_orders.payment_status is
  'unpaid until a gateway capture is verified server-side. Only payment RPCs and webhooks write it.';
comment on column public.food_orders.payment_reference is
  'Opaque gateway payment id (e.g. pay_...). Never card data.';

alter table public.food_orders
  add constraint food_orders_refunded_amount_range
  check (refunded_amount >= 0 and refunded_amount <= total_amount);

-- ---------------------------------------------------------------------------
-- 3. order_payments — one row per checkout attempt
-- ---------------------------------------------------------------------------
create type public.order_payment_state as enum (
  'created',
  'awaiting_payment',
  'verifying',
  'paid',
  'failed',
  'cancelled',
  'expired',
  'needs_review'
);

create table public.order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.food_orders (id) on delete cascade,
  customer_id uuid not null references auth.users (id) on delete cascade,
  provider text not null default 'razorpay',
  attempt smallint not null,
  state public.order_payment_state not null default 'created',
  amount_minor bigint not null,
  currency text not null default 'INR',
  client_token uuid,
  provider_reference text,
  provider_link_id text unique,
  checkout_url text,
  provider_payment_id text unique,
  payment_method public.payment_method,
  link_expires_at timestamptz,
  create_request_id bigint,
  verify_request_id bigint,
  failure_code text,
  failure_reason text,
  verified_at timestamptz,
  paid_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_payments_provider_check check (provider in ('razorpay')),
  constraint order_payments_attempt_range check (attempt between 1 and 20),
  constraint order_payments_amount_positive check (amount_minor > 0),
  constraint order_payments_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint order_payments_unique_attempt unique (order_id, attempt),
  constraint order_payments_unique_client_token unique (order_id, client_token)
);

comment on table public.order_payments is
  'Checkout attempt for a dine-in order. Amount is always derived from food_orders.total_amount, never from the client. Written only by payment RPCs and the signature-verified webhook.';

create index order_payments_order_idx on public.order_payments (order_id, attempt desc);
create index order_payments_state_idx on public.order_payments (state, created_at);

create trigger order_payments_set_updated_at
  before update on public.order_payments
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. order_refunds — one refund per paid attempt
-- ---------------------------------------------------------------------------
create table public.order_refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.order_payments (id) on delete cascade,
  order_id uuid not null references public.food_orders (id) on delete cascade,
  provider_refund_id text unique,
  amount_minor bigint not null check (amount_minor > 0),
  status public.refund_status not null default 'requested',
  reason text,
  request_id bigint,
  failure_reason text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_refunds_unique_payment unique (payment_id),
  constraint order_refunds_reason_length check (reason is null or char_length(reason) <= 300)
);

comment on table public.order_refunds is
  'Full refund for a paid dine-in order. Created when a paid order is cancelled, or manually requested. Only the gateway confirmation moves it to refunded.';

create trigger order_refunds_set_updated_at
  before update on public.order_refunds
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. payment_events — webhook dedupe + audit. No API role can read this.
-- ---------------------------------------------------------------------------
create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'razorpay',
  event_key text not null unique,
  event_type text not null,
  payment_id uuid references public.order_payments (id) on delete set null,
  order_id uuid references public.food_orders (id) on delete set null,
  outcome text not null,
  detail jsonb,
  received_at timestamptz not null default now()
);

comment on table public.payment_events is
  'Deduplicated gateway events. Stores the event identity, resolved ids and an outcome, never the raw payload (which can carry customer PII).';

alter table public.payment_events enable row level security;
revoke all on table public.payment_events from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Helpers
-- ---------------------------------------------------------------------------
create or replace function private.payment_payload(p_payment_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'payment_id', p.id,
    'state', p.state,
    'amount_minor', p.amount_minor,
    'currency', p.currency,
    'checkout_url', p.checkout_url,
    'provider_payment_id', p.provider_payment_id,
    'payment_method', p.payment_method,
    'failure_code', p.failure_code,
    'failure_reason', p.failure_reason,
    'link_expires_at', p.link_expires_at,
    'paid_at', p.paid_at,
    'created_at', p.created_at,
    'refund', case
      when r.id is null then null
      else jsonb_build_object(
        'status', r.status,
        'amount_minor', r.amount_minor,
        'provider_refund_id', r.provider_refund_id,
        'failure_reason', r.failure_reason
      )
    end
  )
  from public.order_payments p
  left join public.order_refunds r on r.payment_id = p.id
  where p.id = p_payment_id;
$$;

revoke all on function private.payment_payload(uuid) from public, anon, authenticated;

create or replace function private.latest_order_payment(p_order_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.order_payments p
  where p.order_id = p_order_id
  order by p.attempt desc
  limit 1;
$$;

revoke all on function private.latest_order_payment(uuid) from public, anon, authenticated;

create or replace function private.order_payment_summary(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_payment uuid;
begin
  select o.id, o.payment_status, o.payment_method, o.payment_reference, o.paid_at,
         o.refund_status, o.refunded_amount, o.total_amount, o.currency
    into v_order
    from public.food_orders o
   where o.id = p_order_id;

  v_payment := private.latest_order_payment(p_order_id);

  return jsonb_build_object(
    'order_id', v_order.id,
    'payment_status', v_order.payment_status,
    'payment_method', v_order.payment_method,
    'payment_reference', v_order.payment_reference,
    'paid_at', v_order.paid_at,
    'refund_status', v_order.refund_status,
    'refunded_amount', v_order.refunded_amount,
    'amount_minor', round(v_order.total_amount * 100)::bigint,
    'currency', v_order.currency,
    'gateway_configured', private.payment_gateway_ready(),
    'payment', case when v_payment is null then null else private.payment_payload(v_payment) end
  );
end;
$$;

revoke all on function private.order_payment_summary(uuid) from public, anon, authenticated;

create or replace function private.require_payment_viewer(p_order_id uuid)
returns public.food_orders
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order public.food_orders;
begin
  if (select auth.uid()) is null then
    raise exception 'Please sign in';
  end if;

  select * into v_order from public.food_orders where id = p_order_id;
  if v_order.id is null then
    raise exception 'Order not found';
  end if;
  if v_order.customer_id <> (select auth.uid())
     and not private.is_business_member(v_order.business_id) then
    raise exception 'Order not found';
  end if;

  return v_order;
end;
$$;

revoke all on function private.require_payment_viewer(uuid) from public, anon, authenticated;

-- Applies a verified capture to both the attempt and the order.
-- Returns one of: paid | duplicate | duplicate_charge | amount_mismatch |
--                 already_paid_elsewhere | unpaid_order.
create or replace function private.apply_payment_capture(
  p_payment_id uuid,
  p_provider_payment_id text,
  p_amount_minor bigint,
  p_method public.payment_method
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment record;
  v_order record;
  v_method public.payment_method := coalesce(p_method, 'other');
begin
  if p_provider_payment_id is null or p_amount_minor is null then
    return 'amount_mismatch';
  end if;

  select * into v_payment from public.order_payments where id = p_payment_id for update;
  if v_payment.id is null then
    raise exception 'Payment attempt not found';
  end if;

  -- A retried webhook for the same charge is a no-op.
  if v_payment.state = 'paid' then
    if v_payment.provider_payment_id = p_provider_payment_id then
      return 'duplicate';
    end if;
    return 'duplicate_charge';
  end if;

  if p_amount_minor <> v_payment.amount_minor then
    update public.order_payments
       set state = 'needs_review',
           failure_code = 'amount_mismatch',
           failure_reason = format(
             'Gateway captured %s %s but the order requires %s %s',
             p_amount_minor, v_payment.currency, v_payment.amount_minor, v_payment.currency
           ),
           provider_payment_id = coalesce(provider_payment_id, p_provider_payment_id)
     where id = p_payment_id;
    return 'amount_mismatch';
  end if;

  select * into v_order from public.food_orders where id = v_payment.order_id for update;
  if v_order.id is null then
    raise exception 'Order not found';
  end if;
  if v_order.status = 'cancelled' then
    -- Money arrived after the order was cancelled. Record the charge and let
    -- the refund path return it; never resurrect a cancelled order.
    update public.order_payments
       set state = 'paid',
           provider_payment_id = p_provider_payment_id,
           payment_method = v_method,
           paid_at = now(),
           verified_at = now(),
           failure_code = null,
           failure_reason = 'Payment captured after cancellation; refund required'
     where id = p_payment_id;
    update public.food_orders
       set payment_status = 'refund_pending',
           payment_method = v_method,
           payment_reference = p_provider_payment_id,
           paid_at = now()
     where id = v_order.id;
    perform private.ensure_refund(v_payment.id, 'Order was cancelled before the payment landed');
    return 'paid_after_cancel';
  end if;

  if v_order.payment_status = 'paid'
     and v_order.payment_reference is distinct from p_provider_payment_id then
    -- A second successful capture for one order. Keep the money visible and
    -- flag it instead of silently overwriting the first reference.
    update public.order_payments
       set state = 'needs_review',
           provider_payment_id = p_provider_payment_id,
           payment_method = v_method,
           paid_at = now(),
           verified_at = now(),
           failure_code = 'duplicate_charge',
           failure_reason = 'The order was already paid by another payment'
     where id = p_payment_id;
    return 'duplicate_charge';
  end if;

  update public.order_payments
     set state = 'paid',
         provider_payment_id = p_provider_payment_id,
         payment_method = v_method,
         paid_at = now(),
         verified_at = now(),
         failure_code = null,
         failure_reason = null
   where id = p_payment_id;

  update public.food_orders
     set payment_status = 'paid',
         payment_method = v_method,
         payment_reference = p_provider_payment_id,
         paid_at = now()
   where id = v_order.id;

  insert into public.notifications (user_id, type, title, body, data)
  values (
    v_order.customer_id,
    'order'::public.notification_type,
    'Payment received',
    format('%s paid for order %s.', v_order.currency, v_order.reference),
    jsonb_build_object(
      'order_id', v_order.id,
      'business_id', v_order.business_id,
      'kind', 'food_order_paid'
    )
  );

  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id,
         'order'::public.notification_type,
         'Order paid',
         format('%s is paid (%s).', v_order.reference, v_order.currency),
         jsonb_build_object(
           'order_id', v_order.id,
           'business_id', v_order.business_id,
           'kind', 'food_order_paid'
         )
    from public.business_memberships m
   where m.business_id = v_order.business_id
     and m.status = 'active';

  return 'paid';
end;
$$;

revoke all on function private.apply_payment_capture(uuid, text, bigint, public.payment_method)
  from public, anon, authenticated;

-- Creates the single refund row for an attempt and asks the gateway to return
-- the money when the gateway is configured.
create or replace function private.ensure_refund(p_payment_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment record;
  v_refund record;
  v_key_id text;
  v_key_secret text;
  v_request bigint;
begin
  select * into v_payment from public.order_payments where id = p_payment_id for update;
  if v_payment.id is null or v_payment.state <> 'paid' then
    return null;
  end if;

  select * into v_refund from public.order_refunds where payment_id = p_payment_id;
  if v_refund.id is not null and v_refund.status in ('requested', 'processing', 'refunded') then
    return v_refund.id;
  end if;

  if v_refund.id is null then
    insert into public.order_refunds (payment_id, order_id, amount_minor, status, reason)
    values (p_payment_id, v_payment.order_id, v_payment.amount_minor, 'requested',
            left(coalesce(p_reason, 'Order cancelled'), 300))
    returning * into v_refund;
  else
    update public.order_refunds
       set status = 'requested',
           reason = left(coalesce(p_reason, v_refund.reason, 'Order cancelled'), 300),
           failure_reason = null
     where id = v_refund.id
     returning * into v_refund;
  end if;

  update public.food_orders
     set refund_status = 'requested'
   where id = v_payment.order_id
     and refund_status in ('none', 'failed');

  if private.payment_gateway_ready()
     and v_payment.provider_payment_id is not null
     and v_refund.request_id is null then
    v_key_id := private.payment_gateway_secret('key_id');
    v_key_secret := private.payment_gateway_secret('key_secret');

    select net.http_post(
      url := 'https://api.razorpay.com/v1/payments/' || v_payment.provider_payment_id || '/refund',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', private.basic_auth_header(v_key_id, v_key_secret)
      ),
      body := jsonb_build_object(
        'amount', v_refund.amount_minor,
        'speed', 'normal',
        'notes', jsonb_build_object(
          'order_id', v_payment.order_id,
          'refund_id', v_refund.id
        )
      ),
      timeout_milliseconds := 10000
    ) into v_request;

    update public.order_refunds
       set request_id = v_request,
           status = 'processing'
     where id = v_refund.id;

    update public.food_orders set refund_status = 'processing' where id = v_payment.order_id;
  end if;

  return v_refund.id;
end;
$$;

revoke all on function private.ensure_refund(uuid, text) from public, anon, authenticated;

-- A paid order that is cancelled owes the customer a refund. This fires from a
-- trigger so every cancellation path (customer, kitchen, future admin tooling)
-- is covered. Refunds are full-order only: the provider supports partial
-- refunds, but RADIUS has no business rule for partial dine-in refunds.
create or replace function private.auto_refund_cancelled_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment uuid;
begin
  if new.status <> 'cancelled' or old.status = 'cancelled' then
    return new;
  end if;

  select p.id into v_payment
    from public.order_payments p
   where p.order_id = new.id
     and p.state = 'paid'
   order by p.attempt desc
   limit 1;

  if v_payment is null then
    return new;
  end if;

  perform private.ensure_refund(
    v_payment,
    coalesce(nullif(btrim(coalesce(new.cancellation_reason, '')), ''), 'Order cancelled')
  );

  return new;
end;
$$;

revoke all on function private.auto_refund_cancelled_order() from public, anon, authenticated;

create trigger food_orders_auto_refund
  after update of status on public.food_orders
  for each row execute function private.auto_refund_cancelled_order();

-- ---------------------------------------------------------------------------
-- 7. Customer-facing read
-- ---------------------------------------------------------------------------
create or replace function public.get_order_payment(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_payment_viewer(p_order_id);
  return private.order_payment_summary(p_order_id);
end;
$$;

comment on function public.get_order_payment(uuid) is
  'Latest payment attempt and order payment state. Customers see their own orders; venue members see theirs.';

-- ---------------------------------------------------------------------------
-- 8. begin_order_payment — create (or reuse) a checkout attempt
-- ---------------------------------------------------------------------------
create or replace function public.begin_order_payment(
  p_order_id uuid,
  p_client_token uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_order record;
  v_existing record;
  v_payment_id uuid;
  v_attempt smallint;
  v_amount bigint;
  v_reference text;
  v_key_id text;
  v_key_secret text;
  v_request bigint;
  v_body jsonb;
begin
  if v_uid is null then
    raise exception 'Please sign in';
  end if;

  select * into v_order from public.food_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'Order not found';
  end if;
  if v_order.customer_id <> v_uid then
    raise exception 'Only the customer who placed this order can pay for it';
  end if;

  if v_order.payment_status = 'paid' then
    return private.order_payment_summary(p_order_id) || jsonb_build_object('already_paid', true);
  end if;
  if v_order.status not in ('placed', 'accepted') then
    raise exception 'This order can no longer be paid online';
  end if;
  if v_order.currency <> 'INR' then
    raise exception 'Online payment is only available for INR orders';
  end if;

  v_amount := round(v_order.total_amount * 100)::bigint;
  if v_amount <= 0 then
    raise exception 'This order has nothing to pay';
  end if;

  -- Same idempotency token (e.g. a retried request) returns the same attempt.
  if p_client_token is not null then
    select * into v_existing
      from public.order_payments
     where order_id = p_order_id
       and client_token = p_client_token;
    if v_existing.id is not null then
      return private.order_payment_summary(p_order_id)
             || jsonb_build_object('duplicate', true);
    end if;
  end if;

  -- A still-open attempt is reused so a double tap cannot create two charges.
  select * into v_existing
    from public.order_payments
   where order_id = p_order_id
     and state in ('created', 'awaiting_payment', 'verifying')
     and created_at > now() - interval '20 minutes'
   order by attempt desc
   limit 1;

  if v_existing.id is not null then
    return private.order_payment_summary(p_order_id)
           || jsonb_build_object('reused', true);
  end if;

  if not private.payment_gateway_ready() then
    raise exception 'Online payment is not available yet — the restaurant has not connected a payment gateway';
  end if;

  select coalesce(max(attempt), 0) + 1 into v_attempt
    from public.order_payments where order_id = p_order_id;
  if v_attempt > 20 then
    raise exception 'Too many payment attempts for this order. Ask the restaurant to take payment at the table';
  end if;

  v_reference := v_order.reference || '-' || v_attempt::text;
  v_key_id := private.payment_gateway_secret('key_id');
  v_key_secret := private.payment_gateway_secret('key_secret');

  insert into public.order_payments (
    order_id, customer_id, attempt, state, amount_minor, currency, client_token, provider_reference
  )
  values (p_order_id, v_uid, v_attempt, 'created', v_amount, v_order.currency, p_client_token, v_reference)
  returning id into v_payment_id;

  v_body := jsonb_build_object(
    'amount', v_amount,
    'currency', v_order.currency,
    'accept_partial', false,
    'reference_id', v_reference,
    'description', format('RADIUS order %s', v_order.reference),
    'callback_url', private.payment_callback_url(),
    'callback_method', 'get',
    'expire_by', extract(epoch from now() + interval '15 minutes')::bigint,
    'notes', jsonb_build_object(
      'order_id', p_order_id,
      'order_reference', v_order.reference,
      'payment_id', v_payment_id,
      'business_id', v_order.business_id
    )
  );

  select net.http_post(
    url := 'https://api.razorpay.com/v1/payment_links',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', private.basic_auth_header(v_key_id, v_key_secret)
    ),
    body := v_body,
    timeout_milliseconds := 10000
  ) into v_request;

  update public.order_payments
     set create_request_id = v_request
   where id = v_payment_id;

  return private.order_payment_summary(p_order_id);
end;
$$;

comment on function public.begin_order_payment(uuid, uuid) is
  'Starts a hosted Razorpay checkout for a dine-in order. Amount is derived from the stored order total; a retried token or a still-open attempt is reused.';

-- ---------------------------------------------------------------------------
-- 9. refresh_order_payment — collect async gateway results
-- ---------------------------------------------------------------------------
create or replace function public.refresh_order_payment(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment record;
  v_refund record;
  v_response record;
  v_body jsonb;
  v_error text;
begin
  perform private.require_payment_viewer(p_order_id);

  select * into v_payment
    from public.order_payments
   where order_id = p_order_id
   order by attempt desc
   limit 1;

  if v_payment.id is null then
    return private.order_payment_summary(p_order_id);
  end if;

  -- 1. Payment link creation
  if v_payment.state = 'created' and v_payment.create_request_id is not null then
    select status_code, content into v_response
      from net._http_response where id = v_payment.create_request_id;

    if v_response.status_code is not null then
      if v_response.status_code between 200 and 299 then
        begin
          v_body := v_response.content::jsonb;
        exception when others then
          v_body := null;
        end;
        if v_body is not null and v_body->>'short_url' is not null then
          update public.order_payments
             set state = 'awaiting_payment',
                 provider_link_id = v_body->>'id',
                 checkout_url = v_body->>'short_url',
                 link_expires_at = case
                   when v_body->>'expire_by' is not null
                   then to_timestamp((v_body->>'expire_by')::bigint)
                   else now() + interval '15 minutes'
                 end
           where id = v_payment.id;
        else
          update public.order_payments
             set state = 'failed',
                 failure_code = 'gateway_bad_response',
                 failure_reason = 'The payment gateway did not return a checkout link',
                 failed_at = now()
           where id = v_payment.id;
          update public.food_orders
             set payment_status = 'failed'
           where id = p_order_id and payment_status = 'unpaid';
        end if;
      else
        begin
          v_body := v_response.content::jsonb;
        exception when others then
          v_body := null;
        end;
        v_error := coalesce(
          v_body->'error'->>'description',
          'The payment gateway rejected this checkout'
        );
        update public.order_payments
           set state = 'failed',
               failure_code = coalesce(v_body->'error'->>'code', 'gateway_rejected'),
               failure_reason = left(v_error, 300),
               failed_at = now()
         where id = v_payment.id;
        update public.food_orders
           set payment_status = 'failed'
         where id = p_order_id and payment_status = 'unpaid';
      end if;
    end if;
  end if;

  -- 2. Server-side capture verification
  if v_payment.state = 'verifying' and v_payment.verify_request_id is not null then
    select status_code, content into v_response
      from net._http_response where id = v_payment.verify_request_id;

    if v_response.status_code is not null and v_response.status_code between 200 and 299 then
      begin
        v_body := v_response.content::jsonb;
      exception when others then
        v_body := null;
      end;

      if v_body is not null
         and v_body->>'status' = 'paid'
         and (v_body->>'amount_paid')::bigint = v_payment.amount_minor
         and exists (
           select 1
             from jsonb_array_elements(coalesce(v_body->'payments', '[]'::jsonb)) as p
            where p->>'payment_id' = v_payment.provider_payment_id
              and p->>'status' = 'captured'
         ) then
        perform private.apply_payment_capture(
          v_payment.id,
          v_payment.provider_payment_id,
          (v_body->>'amount_paid')::bigint,
          'other'::public.payment_method
        );
      elsif v_body is not null and v_body->>'status' <> 'paid' then
        -- The gateway has not captured this payment. Keep the attempt open so
        -- a later webhook can still confirm it, but stop showing "verifying".
        update public.order_payments
           set state = 'awaiting_payment',
               verify_request_id = null,
               failure_code = 'not_captured',
               failure_reason = format('Gateway reports the payment as %s', coalesce(v_body->>'status', 'unknown'))
         where id = v_payment.id;
      end if;
    end if;
  end if;

  -- 3. Refund response
  select * into v_refund from public.order_refunds where payment_id = v_payment.id;
  if v_refund.id is not null and v_refund.request_id is not null
     and v_refund.status in ('requested', 'processing') then
    select status_code, content into v_response
      from net._http_response where id = v_refund.request_id;

    if v_response.status_code is not null then
      begin
        v_body := v_response.content::jsonb;
      exception when others then
        v_body := null;
      end;

      if v_response.status_code between 200 and 299 and v_body is not null then
        update public.order_refunds
           set provider_refund_id = coalesce(v_body->>'id', provider_refund_id),
               status = case
                 when v_body->>'status' = 'processed' then 'refunded'::public.refund_status
                 when v_body->>'status' in ('pending', 'created') then 'processing'::public.refund_status
                 else 'failed'::public.refund_status
               end,
               processed_at = case when v_body->>'status' = 'processed' then now() else null end,
               failure_reason = case
                 when v_body->>'status' not in ('processed', 'pending', 'created')
                 then left(coalesce(v_body->>'status', 'Refund failed'), 300)
                 else null
               end
         where id = v_refund.id;
      else
        update public.order_refunds
           set status = 'failed',
               failure_reason = left(coalesce(
                 v_body->'error'->>'description',
                 'The payment gateway rejected the refund'
               ), 300)
         where id = v_refund.id;
      end if;
    end if;
  end if;

  perform private.sync_refund_state(p_order_id);

  return private.order_payment_summary(p_order_id);
end;
$$;

comment on function public.refresh_order_payment(uuid) is
  'Drains pg_net responses for link creation, capture verification and refunds, then returns the authoritative payment state.';

-- ---------------------------------------------------------------------------
-- 10. Refund state projection
-- ---------------------------------------------------------------------------
create or replace function private.sync_refund_state(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refund record;
  v_paid bigint;
begin
  select * into v_refund
    from public.order_refunds
   where order_id = p_order_id
   order by created_at desc
   limit 1;

  if v_refund.id is null then
    return;
  end if;

  v_paid := v_refund.amount_minor;

  update public.food_orders
     set refund_status = v_refund.status,
         refunded_amount = case
           when v_refund.status = 'refunded' then least(v_paid, total_amount) / 100.0
           else 0
         end,
         payment_status = case
           when v_refund.status = 'refunded' then 'refunded'::public.payment_status
           when v_refund.status in ('requested', 'processing') then 'refund_pending'::public.payment_status
           when v_refund.status = 'failed' then 'paid'::public.payment_status
           else payment_status
         end
   where id = p_order_id
     and payment_status <> 'refunded';
end;
$$;

revoke all on function private.sync_refund_state(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 11. confirm_order_payment — signed callback from the checkout return
-- ---------------------------------------------------------------------------
create or replace function public.confirm_order_payment(
  p_order_id uuid,
  p_provider_payment_id text,
  p_signature text,
  p_link_id text,
  p_link_reference text,
  p_link_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_order record;
  v_payment record;
  v_secret text;
  v_expected text;
  v_message text;
  v_request bigint;
begin
  if v_uid is null then
    raise exception 'Please sign in';
  end if;

  select * into v_order from public.food_orders where id = p_order_id;
  if v_order.id is null or v_order.customer_id <> v_uid then
    raise exception 'Order not found';
  end if;

  if v_order.payment_status = 'paid' then
    return private.order_payment_summary(p_order_id) || jsonb_build_object('already_paid', true);
  end if;

  select * into v_payment
    from public.order_payments
   where order_id = p_order_id
   order by attempt desc
   limit 1;

  if v_payment.id is null then
    raise exception 'There is no payment to confirm for this order';
  end if;
  if p_provider_payment_id is null or btrim(p_provider_payment_id) = '' then
    raise exception 'That payment could not be verified';
  end if;
  if v_payment.provider_link_id is null or p_link_id is distinct from v_payment.provider_link_id then
    raise exception 'That payment could not be verified';
  end if;
  if p_link_reference is distinct from v_payment.provider_reference then
    raise exception 'That payment could not be verified';
  end if;

  v_secret := private.payment_gateway_secret('key_secret');
  if v_secret is null then
    raise exception 'Online payment is not available right now';
  end if;

  -- Razorpay payment-link callback signature:
  --   payment_link_id|payment_link_reference_id|payment_link_status|payment_id
  v_message := v_payment.provider_link_id || '|' || v_payment.provider_reference || '|'
               || coalesce(p_link_status, '') || '|' || p_provider_payment_id;
  v_expected := private.hmac_sha256_hex(v_message, v_secret);

  if p_signature is null or not private.secure_equals(v_expected, p_signature) then
    raise exception 'That payment could not be verified';
  end if;

  -- The signature proves the callback came from the gateway, but the amount
  -- and capture state still come from the gateway API, never from the client.
  select net.http_get(
    url := 'https://api.razorpay.com/v1/payment_links/' || v_payment.provider_link_id,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', private.basic_auth_header(
        private.payment_gateway_secret('key_id'),
        v_secret
      )
    ),
    timeout_milliseconds := 10000
  ) into v_request;

  update public.order_payments
     set state = 'verifying',
         provider_payment_id = p_provider_payment_id,
         verify_request_id = v_request,
         failure_code = null,
         failure_reason = null
   where id = v_payment.id;

  return private.order_payment_summary(p_order_id);
end;
$$;

comment on function public.confirm_order_payment(uuid, text, text, text, text, text) is
  'Verifies the signed checkout callback and asks Razorpay to confirm the capture. Never marks an order paid from client data alone.';

-- ---------------------------------------------------------------------------
-- 12. cancel_order_payment — abandoned checkout
-- ---------------------------------------------------------------------------
create or replace function public.cancel_order_payment(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_order record;
  v_payment record;
  v_request bigint;
begin
  if v_uid is null then
    raise exception 'Please sign in';
  end if;

  select * into v_order from public.food_orders where id = p_order_id;
  if v_order.id is null or v_order.customer_id <> v_uid then
    raise exception 'Order not found';
  end if;
  if v_order.payment_status = 'paid' then
    raise exception 'This order is already paid';
  end if;

  select * into v_payment
    from public.order_payments
   where order_id = p_order_id
     and state in ('created', 'awaiting_payment', 'verifying')
   order by attempt desc
   limit 1;

  if v_payment.id is not null then
    if v_payment.provider_link_id is not null and private.payment_gateway_ready() then
      select net.http_post(
        url := 'https://api.razorpay.com/v1/payment_links/' || v_payment.provider_link_id || '/cancel',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', private.basic_auth_header(
            private.payment_gateway_secret('key_id'),
            private.payment_gateway_secret('key_secret')
          )
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 10000
      ) into v_request;
    end if;

    update public.order_payments
       set state = 'cancelled',
           failure_code = 'cancelled_by_customer',
           failure_reason = 'Checkout was closed before payment',
           failed_at = now()
     where id = v_payment.id;
  end if;

  return private.order_payment_summary(p_order_id);
end;
$$;

comment on function public.cancel_order_payment(uuid) is
  'Customer abandons a checkout: cancels the hosted link attempt. A late capture is still recorded and refunded.';

-- ---------------------------------------------------------------------------
-- 13. request_order_refund — retry / manual refund for a cancelled paid order
-- ---------------------------------------------------------------------------
create or replace function public.request_order_refund(
  p_order_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_payment record;
  v_refund record;
begin
  select * into v_order from public.food_orders where id = p_order_id;
  if v_order.id is null then
    raise exception 'Order not found';
  end if;
  if v_order.customer_id <> (select auth.uid())
     and not private.is_business_member(v_order.business_id) then
    raise exception 'Order not found';
  end if;
  if v_order.status <> 'cancelled' then
    raise exception 'Only a cancelled order can be refunded';
  end if;

  select * into v_payment
    from public.order_payments
   where order_id = p_order_id and state = 'paid'
   order by attempt desc
   limit 1;
  if v_payment.id is null then
    raise exception 'This order has no captured payment to refund';
  end if;

  select * into v_refund from public.order_refunds where payment_id = v_payment.id;
  if v_refund.id is not null and v_refund.status = 'refunded' then
    return private.order_payment_summary(p_order_id) || jsonb_build_object('already_refunded', true);
  end if;

  perform private.ensure_refund(
    v_payment.id,
    coalesce(
      nullif(btrim(coalesce(p_reason, '')), ''),
      nullif(btrim(coalesce(v_order.cancellation_reason, '')), ''),
      'Order cancelled'
    )
  );
  perform private.sync_refund_state(p_order_id);

  return private.order_payment_summary(p_order_id);
end;
$$;

comment on function public.request_order_refund(uuid, text) is
  'Full refund for a cancelled paid order. The only refund rule RADIUS has: no partial refunds, no refunds for active orders.';

-- ---------------------------------------------------------------------------
-- 14. Webhook ingestion — signature verified, deduplicated, ordered safely
-- ---------------------------------------------------------------------------
create or replace function private.find_payment_for_event(p_event jsonb)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link jsonb := p_event->'payload'->'payment_link'->'entity';
  v_payment jsonb := p_event->'payload'->'payment'->'entity';
  v_refund jsonb := p_event->'payload'->'refund'->'entity';
  v_id uuid;
begin
  select p.id into v_id
    from public.order_payments p
   where (v_link->>'id' is not null and p.provider_link_id = v_link->>'id')
      or (v_payment->>'id' is not null and p.provider_payment_id = v_payment->>'id')
      or (v_refund->>'payment_id' is not null and p.provider_payment_id = v_refund->>'payment_id')
      or (v_link->>'reference_id' is not null and p.provider_reference = v_link->>'reference_id')
      or (v_payment->'notes'->>'payment_id' is not null
          and p.id = (v_payment->'notes'->>'payment_id')::uuid)
   order by p.attempt desc
   limit 1;

  return v_id;
end;
$$;

revoke all on function private.find_payment_for_event(jsonb) from public, anon, authenticated;

create or replace function public.razorpay_webhook(p_body text, p_signature text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_event jsonb;
  v_type text;
  v_event_id uuid;
  v_key text;
  v_payment_id uuid;
  v_order_id uuid;
  v_payment record;
  v_outcome text;
  v_amount bigint;
  v_method public.payment_method;
  v_refund jsonb;
  v_refund_row record;
begin
  v_secret := private.payment_gateway_secret('webhook_secret');
  if v_secret is null then
    raise exception 'Payment webhook is not configured';
  end if;
  if coalesce(btrim(p_body), '') = '' or coalesce(btrim(p_signature), '') = '' then
    raise exception 'Missing webhook signature';
  end if;

  -- The signature covers the exact raw body. Anything else is rejected before
  -- a single field is trusted.
  if not private.secure_equals(private.hmac_sha256_hex(p_body, v_secret), p_signature) then
    insert into public.payment_events (event_key, event_type, outcome, detail)
    values (
      'invalid-signature:' || gen_random_uuid()::text,
      'invalid_signature',
      'rejected_signature',
      jsonb_build_object('received_at', now())
    );
    raise exception 'Invalid webhook signature';
  end if;

  begin
    v_event := p_body::jsonb;
  exception when others then
    raise exception 'Webhook body is not valid JSON';
  end;

  v_type := v_event->>'event';
  if v_type is null then
    raise exception 'Webhook is missing an event type';
  end if;

  v_payment_id := private.find_payment_for_event(v_event);
  v_payment := null;
  if v_payment_id is not null then
    select * into v_payment from public.order_payments where id = v_payment_id;
    v_order_id := v_payment.order_id;
  end if;

  -- Deterministic identity per event + resource + state: Razorpay retries and
  -- duplicate deliveries collapse into one row, and therefore one effect.
  v_key := v_type || ':' || coalesce(
    v_event->'payload'->'payment_link'->'entity'->>'id',
    v_event->'payload'->'payment'->'entity'->>'id',
    v_event->'payload'->'refund'->'entity'->>'id',
    'unknown'
  ) || ':' || coalesce(
    v_event->'payload'->'payment'->'entity'->>'status',
    v_event->'payload'->'payment_link'->'entity'->>'status',
    v_event->'payload'->'refund'->'entity'->>'status',
    'none'
  );

  insert into public.payment_events (
    event_key, event_type, payment_id, order_id, outcome, detail
  )
  values (
    v_key, v_type, v_payment_id, v_order_id, 'received',
    jsonb_build_object(
      'amount', coalesce(
        v_event->'payload'->'payment'->'entity'->>'amount',
        v_event->'payload'->'payment_link'->'entity'->>'amount_paid',
        v_event->'payload'->'refund'->'entity'->>'amount'
      )
    )
  )
  on conflict (event_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    return jsonb_build_object('event', v_type, 'duplicate', true);
  end if;

  if v_payment_id is null then
    update public.payment_events
       set outcome = 'unmapped',
           detail = jsonb_build_object('reason', 'No RADIUS payment attempt matches this event')
     where id = v_event_id;
    return jsonb_build_object('event', v_type, 'outcome', 'unmapped');
  end if;

  if v_type in ('payment_link.paid', 'payment.captured', 'order.paid') then
    v_amount := coalesce(
      (v_event->'payload'->'payment'->'entity'->>'amount')::bigint,
      (v_event->'payload'->'payment_link'->'entity'->>'amount_paid')::bigint
    );
    v_method := case v_event->'payload'->'payment'->'entity'->>'method'
      when 'card' then 'card'::public.payment_method
      when 'upi' then 'upi'::public.payment_method
      when 'netbanking' then 'netbanking'::public.payment_method
      when 'wallet' then 'wallet'::public.payment_method
      else 'other'::public.payment_method
    end;

    if v_amount is null then
      v_outcome := 'missing_amount';
    else
      v_outcome := private.apply_payment_capture(
        v_payment_id,
        coalesce(
          v_event->'payload'->'payment'->'entity'->>'id',
          v_payment.provider_payment_id
        ),
        v_amount,
        v_method
      );
    end if;

  elsif v_type in ('payment.failed', 'payment_link.cancelled', 'payment_link.expired') then
    if v_payment.state = 'paid' then
      -- A late failure must never unpick a verified capture.
      v_outcome := 'ignored_already_paid';
    else
      update public.order_payments
         set state = case
               when v_type = 'payment.failed' then 'failed'::public.order_payment_state
               when v_type = 'payment_link.cancelled' then 'cancelled'::public.order_payment_state
               else 'expired'::public.order_payment_state
             end,
             failure_code = coalesce(
               v_event->'payload'->'payment'->'entity'->>'error_code',
               v_type
             ),
             failure_reason = left(coalesce(
               v_event->'payload'->'payment'->'entity'->>'error_description',
               'Payment was not completed'
             ), 300),
             failed_at = now()
       where id = v_payment_id;

      update public.food_orders
         set payment_status = 'failed'
       where id = v_payment.order_id
         and payment_status = 'unpaid';
      v_outcome := 'failed';
    end if;

  elsif v_type in ('refund.created', 'refund.processed', 'refund.failed') then
    v_refund := v_event->'payload'->'refund'->'entity';
    select * into v_refund_row from public.order_refunds where payment_id = v_payment_id;

    if v_payment.state <> 'paid' then
      v_outcome := 'refund_before_capture';
    elsif v_refund_row.id is null then
      -- Gateway-initiated refund: import it so RADIUS stays truthful.
      insert into public.order_refunds (
        payment_id, order_id, provider_refund_id, amount_minor, status,
        reason, processed_at
      )
      values (
        v_payment_id, v_payment.order_id, v_refund->>'id',
        coalesce((v_refund->>'amount')::bigint, v_payment.amount_minor),
        case
          when v_type = 'refund.processed' then 'refunded'::public.refund_status
          when v_type = 'refund.failed' then 'failed'::public.refund_status
          else 'processing'::public.refund_status
        end,
        'Refunded by the payment gateway',
        case when v_type = 'refund.processed' then now() else null end
      );
      v_outcome := 'refund_imported';
    else
      update public.order_refunds
         set provider_refund_id = coalesce(v_refund->>'id', provider_refund_id),
             status = case
               when v_type = 'refund.processed' then 'refunded'::public.refund_status
               when v_type = 'refund.failed' then 'failed'::public.refund_status
               else 'processing'::public.refund_status
             end,
             processed_at = case when v_type = 'refund.processed' then now() else processed_at end,
             failure_reason = case
               when v_type = 'refund.failed' then left(coalesce(v_refund->>'status', 'Refund failed'), 300)
               else null
             end
       where id = v_refund_row.id;
      v_outcome := 'refund_' || v_type;
    end if;

    perform private.sync_refund_state(v_payment.order_id);

  else
    v_outcome := 'ignored';
  end if;

  update public.payment_events
     set outcome = v_outcome
   where id = v_event_id;

  return jsonb_build_object('event', v_type, 'outcome', v_outcome);
end;
$$;

comment on function public.razorpay_webhook(text, text) is
  'Razorpay webhook receiver. Verifies the HMAC-SHA256 signature over the raw body, deduplicates on event identity, and applies capture/failure/refund state. Safe to retry.';

-- ---------------------------------------------------------------------------
-- 15. Venue view: payment visibility without customer identity
-- ---------------------------------------------------------------------------
create or replace view public.staff_dine_in_orders as
select
  o.id            as order_id,
  o.reference,
  o.business_id,
  o.status,
  o.item_count,
  o.total_amount,
  o.currency,
  o.note,
  o.created_at,
  o.updated_at,
  o.payment_status,
  o.payment_method,
  o.payment_reference,
  o.paid_at,
  o.refund_status,
  o.refunded_amount,
  latest.state    as payment_attempt_state
from public.food_orders o
left join lateral (
  select p.state
    from public.order_payments p
   where p.order_id = o.id
   order by p.attempt desc
   limit 1
) latest on true
where private.is_business_member(o.business_id);

comment on view public.staff_dine_in_orders is
  'Venue dine-in board: reference, status, counts, total and payment state. No customer identity. Payment fields are read-only projections.';

-- ---------------------------------------------------------------------------
-- 16. RLS + grants: reads only, RPC-only writes
-- ---------------------------------------------------------------------------
alter table public.order_payments enable row level security;
alter table public.order_refunds enable row level security;

create policy order_payments_select_visible
  on public.order_payments for select
  to authenticated
  using (private.can_view_food_order(order_id));

create policy order_refunds_select_visible
  on public.order_refunds for select
  to authenticated
  using (private.can_view_food_order(order_id));

revoke all on table public.order_payments,
                     public.order_refunds,
                     public.staff_dine_in_orders
  from public, anon, authenticated;

grant select on table public.order_payments,
                     public.order_refunds,
                     public.staff_dine_in_orders
  to authenticated;

revoke all on function public.get_order_payment(uuid) from public, anon, authenticated;
revoke all on function public.begin_order_payment(uuid, uuid) from public, anon, authenticated;
revoke all on function public.refresh_order_payment(uuid) from public, anon, authenticated;
revoke all on function public.confirm_order_payment(uuid, text, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.cancel_order_payment(uuid) from public, anon, authenticated;
revoke all on function public.request_order_refund(uuid, text) from public, anon, authenticated;
revoke all on function public.razorpay_webhook(text, text) from public, anon, authenticated;

grant execute on function public.get_order_payment(uuid) to authenticated;
grant execute on function public.begin_order_payment(uuid, uuid) to authenticated;
grant execute on function public.refresh_order_payment(uuid) to authenticated;
grant execute on function public.confirm_order_payment(uuid, text, text, text, text, text)
  to authenticated;
grant execute on function public.cancel_order_payment(uuid) to authenticated;
grant execute on function public.request_order_refund(uuid, text) to authenticated;

-- The webhook arrives without a JWT. Its signature is the credential.
grant execute on function public.razorpay_webhook(text, text) to anon, authenticated;

-- The venue board must not be writable, and payment rows must never be
-- writable by a client even when RLS would allow a read.
-- ---------------------------------------------------------------------------
-- 17. Self-check
-- ---------------------------------------------------------------------------
do $$
declare
  v_rel text;
  v_fn text;
begin
  foreach v_rel in array array[
    'order_payments', 'order_refunds', 'staff_dine_in_orders', 'payment_events'
  ] loop
    if has_table_privilege('anon', format('public.%I', v_rel), 'SELECT')
       or has_table_privilege('anon', format('public.%I', v_rel), 'INSERT')
       or has_table_privilege('anon', format('public.%I', v_rel), 'UPDATE')
       or has_table_privilege('anon', format('public.%I', v_rel), 'DELETE') then
      raise exception 'payment hardening failed: anon has privileges on %', v_rel;
    end if;

    if has_table_privilege('authenticated', format('public.%I', v_rel), 'INSERT')
       or has_table_privilege('authenticated', format('public.%I', v_rel), 'UPDATE')
       or has_table_privilege('authenticated', format('public.%I', v_rel), 'DELETE') then
      raise exception 'payment hardening failed: authenticated can write % directly', v_rel;
    end if;
  end loop;

  foreach v_fn in array array[
    'public.begin_order_payment(uuid, uuid)',
    'public.confirm_order_payment(uuid, text, text, text, text, text)',
    'public.cancel_order_payment(uuid)',
    'public.request_order_refund(uuid, text)'
  ] loop
    if has_function_privilege('anon', v_fn, 'EXECUTE') then
      raise exception 'payment hardening failed: anon can execute %', v_fn;
    end if;
    if not has_function_privilege('authenticated', v_fn, 'EXECUTE') then
      raise exception 'payment hardening failed: authenticated lost %', v_fn;
    end if;
  end loop;

  if has_function_privilege('authenticated', 'public.razorpay_webhook(text, text)', 'EXECUTE') is not true then
    raise exception 'payment hardening failed: webhook is not callable';
  end if;

  if has_table_privilege('authenticated', 'private.payment_gateway', 'SELECT') then
    raise exception 'payment hardening failed: gateway configuration is readable';
  end if;
end;
$$;
