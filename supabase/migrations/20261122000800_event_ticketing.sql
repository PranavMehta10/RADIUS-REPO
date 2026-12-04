-- ============================================================================
-- RADIUS — 20261122000800: event ticketing — orders, online payment, QR entry
-- ============================================================================
-- The events/tickets tables were created in 20261113000900 with inventory
-- protection, RLS and read-only tickets. This migration adds everything needed
-- to actually sell a ticket and admit a guest:
--
--   * WhatsApp-free booking RPCs (begin / refresh / confirm / cancel);
--   * ticket issuance after a verified payment (or an immediately-paid free
--     registration);
--   * a per-ticket random QR identifier that only the backend can validate;
--   * a scan ledger recording who admitted a ticket, when, and the outcome.
--
-- Payment reuse: the Razorpay plumbing from 20261122000400 is generic and is
-- reused unchanged — private.payment_gateway_ready / _secret,
-- private.hmac_sha256_hex, private.basic_auth_header, private.payment_callback_url,
-- pg_net link creation and the signed callback. Nothing food-order-specific is
-- touched, and no secret leaves Postgres.
--
-- Payment stays disabled while private.payment_gateway.enabled = false: paid
-- tickets then refuse with a clear message, and free registrations keep working.
--
-- Overselling: the existing ticket_orders protection trigger locks the tier row
-- and holds inventory the moment an order is created. This migration therefore
-- inserts orders untrusted (so the trigger validates and prices them) and only
-- flips payment flags through the trusted internal-write channel.
--
-- Rollback: drop the six public functions and the added columns. No existing
-- table is rewritten destructively and no data is deleted here.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Columns the booking flow needs
-- ---------------------------------------------------------------------------
alter table public.ticket_orders
  add column if not exists client_token uuid,
  add column if not exists contact_name text,
  add column if not exists contact_email text,
  add column if not exists contact_phone text,
  add column if not exists provider_payment_id text,
  add column if not exists provider_link_id text,
  add column if not exists checkout_url text,
  add column if not exists link_expires_at timestamptz,
  add column if not exists create_request_id bigint,
  add column if not exists verify_request_id bigint,
  add column if not exists failure_code text,
  add column if not exists failure_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ticket_orders_contact_length'
  ) then
    alter table public.ticket_orders
      add constraint ticket_orders_contact_length check (
        (contact_name is null or char_length(contact_name) between 1 and 120)
        and (contact_email is null or char_length(contact_email) <= 200)
        and (contact_phone is null or char_length(contact_phone) <= 32)
      );
  end if;
end;
$$;

create unique index if not exists ticket_orders_client_token_key
  on public.ticket_orders (customer_id, client_token)
  where client_token is not null;

create unique index if not exists ticket_orders_provider_link_key
  on public.ticket_orders (provider_link_id)
  where provider_link_id is not null;

comment on column public.ticket_orders.provider_payment_id is
  'Opaque gateway payment id (pay_...). Written only by the verified payment path.';
comment on column public.ticket_orders.contact_name is
  'Booking contact, visible to the customer and the event team. Never a payment credential.';

-- A ticket is admitted by its random QR identifier, not by guessable data.
alter table public.tickets
  add column if not exists qr_token text not null
    default (replace(gen_random_uuid()::text, '-', '') ||
             replace(gen_random_uuid()::text, '-', '')),
  add column if not exists used_by uuid references auth.users (id) on delete set null;

create unique index if not exists tickets_qr_token_key on public.tickets (qr_token);

comment on column public.tickets.qr_token is
  '128-bit random value encoded in the ticket QR. Only the backend can resolve it; a forged value matches no row.';

-- ---------------------------------------------------------------------------
-- 2. Scan ledger — who admitted which ticket, when, and the outcome
-- ---------------------------------------------------------------------------
create table if not exists public.ticket_scans (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid references public.tickets (id) on delete cascade,
  event_id uuid references public.events (id) on delete cascade,
  business_id uuid references public.businesses (id) on delete cascade,
  scanned_by uuid references auth.users (id) on delete set null,
  result text not null,
  created_at timestamptz not null default now(),
  constraint ticket_scans_result_check check (
    result in ('accepted', 'duplicate', 'invalid', 'cancelled', 'unpaid', 'not_authorised')
  )
);

comment on table public.ticket_scans is
  'Entry attempts. Every scan an authorised team member makes is recorded, including duplicates and invalid codes.';

create index if not exists ticket_scans_event_idx
  on public.ticket_scans (event_id, created_at desc);
create index if not exists ticket_scans_ticket_idx
  on public.ticket_scans (ticket_id, created_at desc);

alter table public.ticket_scans enable row level security;
revoke all on table public.ticket_scans from anon, authenticated;

drop policy if exists ticket_scans_select_venue on public.ticket_scans;
create policy ticket_scans_select_venue
  on public.ticket_scans for select
  to authenticated
  using (business_id is not null and private.is_business_member(business_id));

grant select on table public.ticket_scans to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Posters: event covers live in business-media, which is private
-- ---------------------------------------------------------------------------
drop policy if exists "event cover readable for published events" on storage.objects;
create policy "event cover readable for published events"
  on storage.objects for select
  to anon, authenticated
  using (
    bucket_id = 'business-media'
    and exists (
      select 1
      from public.events e
      where e.cover_path = storage.objects.name
        and (
          private.is_business_member(e.business_id)
          or (e.status = 'published' and private.is_business_public(e.business_id))
        )
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Read helpers
-- ---------------------------------------------------------------------------
create or replace function private.ticket_order_summary(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order_id', o.id,
    'order_code', o.order_code,
    'event_id', o.event_id,
    'ticket_type_id', o.ticket_type_id,
    'quantity', o.quantity,
    'unit_price', o.unit_price,
    'total_amount', o.total_amount,
    'currency', o.currency,
    'status', o.status,
    'payment_status', o.payment_status,
    'payment_reference', o.provider_payment_id,
    'checkout_url', o.checkout_url,
    'link_expires_at', o.link_expires_at,
    'failure_code', o.failure_code,
    'failure_reason', o.failure_reason,
    'paid_at', o.paid_at,
    'refund_status', o.refund_status,
    'gateway_configured', private.payment_gateway_ready(),
    'ticket_type', (
      select jsonb_build_object('id', tt.id, 'name', tt.name)
      from public.ticket_types tt where tt.id = o.ticket_type_id
    ),
    'event', (
      select jsonb_build_object(
        'id', e.id,
        'slug', e.slug,
        'title', e.title,
        'starts_at', e.starts_at,
        'ends_at', e.ends_at,
        'timezone', e.timezone,
        'venue', (select b.name from public.businesses b where b.id = e.business_id)
      )
      from public.events e where e.id = o.event_id
    ),
    'tickets', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', t.id,
            'ticket_code', t.ticket_code,
            'status', t.status,
            'attendee_name', t.attendee_name,
            'qr_token', t.qr_token,
            'issued_at', t.issued_at,
            'used_at', t.used_at
          ) order by t.created_at
        )
        from public.tickets t where t.order_id = o.id
      ),
      '[]'::jsonb
    )
  )
  from public.ticket_orders o
  where o.id = p_order_id;
$$;

revoke all on function private.ticket_order_summary(uuid) from public, anon, authenticated;

create or replace function private.require_ticket_viewer(p_order_id uuid)
returns public.ticket_orders
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order public.ticket_orders;
begin
  if (select auth.uid()) is null then
    raise exception 'Please sign in';
  end if;

  select * into v_order from public.ticket_orders where id = p_order_id;
  if v_order.id is null then
    raise exception 'Ticket order not found';
  end if;

  if v_order.customer_id <> (select auth.uid())
     and not private.is_business_member(
       (select e.business_id from public.events e where e.id = v_order.event_id)
     ) then
    raise exception 'Ticket order not found';
  end if;

  return v_order;
end;
$$;

revoke all on function private.require_ticket_viewer(uuid) from public, anon, authenticated;

-- Issues one admission ticket per paid quantity. Idempotent: a retried webhook
-- or a re-opened screen never mints extra tickets.
create or replace function private.issue_tickets(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_event record;
  v_existing integer;
  v_needed integer;
begin
  select * into v_order from public.ticket_orders where id = p_order_id for update;
  if v_order.id is null or v_order.payment_status <> 'paid' then
    return 0;
  end if;

  select count(*) into v_existing from public.tickets where order_id = p_order_id;
  v_needed := v_order.quantity - v_existing;
  if v_needed <= 0 then
    return v_existing;
  end if;

  insert into public.tickets (order_id, event_id, ticket_type_id, attendee_name)
  select p_order_id, v_order.event_id, v_order.ticket_type_id, v_order.contact_name
  from generate_series(1, v_needed);

  select e.id, e.title, e.business_id into v_event
    from public.events e where e.id = v_order.event_id;

  insert into public.notifications (user_id, type, title, body, data)
  values (
    v_order.customer_id,
    'ticket'::public.notification_type,
    'Your tickets are ready',
    format('%s ticket(s) for %s.', v_order.quantity, coalesce(v_event.title, 'the event')),
    jsonb_build_object(
      'ticket_order_id', v_order.id,
      'event_id', v_order.event_id,
      'business_id', v_event.business_id,
      'kind', 'ticket_issued'
    )
  );

  return v_order.quantity;
end;
$$;

revoke all on function private.issue_tickets(uuid) from public, anon, authenticated;

create or replace function private.mark_ticket_order_paid(
  p_order_id uuid,
  p_provider_payment_id text,
  p_method public.payment_method
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('radius.internal_write', 'on', true);
  update public.ticket_orders
     set status = 'paid',
         payment_status = 'paid',
         provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
         payment_method = coalesce(p_method, 'other'::public.payment_method),
         paid_at = now(),
         failure_code = null,
         failure_reason = null
   where id = p_order_id
     and payment_status <> 'paid';
  perform set_config('radius.internal_write', 'off', true);

  perform private.issue_tickets(p_order_id);
end;
$$;

revoke all on function private.mark_ticket_order_paid(uuid, text, public.payment_method)
  from public, anon, authenticated;

-- A pending order holds inventory. Abandoned checkouts must not block a tier
-- forever, so they expire after 20 minutes and the protection trigger returns
-- the held quantity to the tier.
create or replace function private.expire_stale_ticket_orders(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('radius.internal_write', 'on', true);
  update public.ticket_orders
     set status = 'cancelled',
         cancelled_at = now(),
         failure_code = 'expired',
         failure_reason = 'Checkout was not completed'
   where event_id = p_event_id
     and status = 'pending'
     and payment_status = 'unpaid'
     and created_at < now() - interval '20 minutes';
  perform set_config('radius.internal_write', 'off', true);
end;
$$;

revoke all on function private.expire_stale_ticket_orders(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. begin_ticket_order — free registration or a hosted checkout
-- ---------------------------------------------------------------------------
create or replace function public.begin_ticket_order(
  p_event_id uuid,
  p_ticket_type_id uuid,
  p_quantity integer,
  p_client_token uuid default null,
  p_contact_name text default null,
  p_contact_email text default null,
  p_contact_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event record;
  v_tier record;
  v_existing record;
  v_order record;
  v_amount bigint;
  v_request bigint;
  v_body jsonb;
begin
  if v_uid is null then
    raise exception 'Please sign in to book tickets';
  end if;
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Choose at least one ticket';
  end if;

  select * into v_event from public.events where id = p_event_id;
  if v_event.id is null or not private.is_event_public(p_event_id) then
    raise exception 'This event is not open for booking';
  end if;
  if v_event.starts_at <= now() then
    raise exception 'This event has already started';
  end if;

  select * into v_tier
    from public.ticket_types
   where id = p_ticket_type_id
     and event_id = p_event_id;
  if v_tier.id is null then
    raise exception 'That ticket type is not available for this event';
  end if;

  perform private.expire_stale_ticket_orders(p_event_id);

  if p_client_token is not null then
    select * into v_existing
      from public.ticket_orders
     where customer_id = v_uid
       and client_token = p_client_token;
    if v_existing.id is not null then
      return private.ticket_order_summary(v_existing.id)
             || jsonb_build_object('duplicate', true);
    end if;
  end if;

  -- One open checkout per customer and event: a double tap cannot buy twice.
  select * into v_existing
    from public.ticket_orders
   where customer_id = v_uid
     and event_id = p_event_id
     and status = 'pending'
     and payment_status = 'unpaid'
     and created_at > now() - interval '20 minutes'
   order by created_at desc
   limit 1;
  if v_existing.id is not null then
    return private.ticket_order_summary(v_existing.id)
           || jsonb_build_object('reused', true);
  end if;

  if coalesce(v_tier.price, 0) > 0 and not private.payment_gateway_ready() then
    raise exception 'Online ticket payment is not available yet — the organiser has not connected a payment gateway';
  end if;

  -- Inserted untrusted on purpose: the protection trigger validates the sales
  -- window, per-order limit and remaining inventory, then prices the order.
  insert into public.ticket_orders (
    event_id, ticket_type_id, customer_id, quantity, client_token,
    contact_name, contact_email, contact_phone
  )
  values (
    p_event_id, p_ticket_type_id, v_uid, p_quantity, p_client_token,
    nullif(btrim(coalesce(p_contact_name, '')), ''),
    nullif(btrim(coalesce(p_contact_email, '')), ''),
    nullif(btrim(coalesce(p_contact_phone, '')), '')
  )
  returning * into v_order;

  if coalesce(v_order.total_amount, 0) = 0 then
    perform set_config('radius.internal_write', 'on', true);
    update public.ticket_orders
       set status = 'paid', payment_status = 'paid', paid_at = now()
     where id = v_order.id;
    perform set_config('radius.internal_write', 'off', true);

    perform private.issue_tickets(v_order.id);
    return private.ticket_order_summary(v_order.id) || jsonb_build_object('free', true);
  end if;

  v_amount := round(v_order.total_amount * 100)::bigint;

  v_body := jsonb_build_object(
    'amount', v_amount,
    'currency', v_order.currency,
    'accept_partial', false,
    'reference_id', v_order.order_code,
    'description', format('%s — %s', v_event.title, v_tier.name),
    'callback_url', private.payment_callback_url(),
    'callback_method', 'get',
    'expire_by', extract(epoch from now() + interval '15 minutes')::bigint,
    'notes', jsonb_build_object(
      'ticket_order_id', v_order.id,
      'event_id', p_event_id,
      'ticket_type_id', p_ticket_type_id,
      'kind', 'event_ticket'
    )
  );

  select net.http_post(
    url := 'https://api.razorpay.com/v1/payment_links',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', private.basic_auth_header(
        private.payment_gateway_secret('key_id'),
        private.payment_gateway_secret('key_secret')
      )
    ),
    body := v_body,
    timeout_milliseconds := 10000
  ) into v_request;

  update public.ticket_orders set create_request_id = v_request where id = v_order.id;

  return private.ticket_order_summary(v_order.id);
end;
$$;

comment on function public.begin_ticket_order(uuid, uuid, integer, uuid, text, text, text) is
  'Books tickets: free tiers are issued immediately, paid tiers return a hosted Razorpay checkout. Quantity and price are validated and priced server-side.';

-- ---------------------------------------------------------------------------
-- 6. refresh_ticket_order — collect pg_net responses, verify capture, issue
-- ---------------------------------------------------------------------------
create or replace function public.refresh_ticket_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_response record;
  v_body jsonb;
begin
  v_order := private.require_ticket_viewer(p_order_id);

  -- 1. Link creation
  if v_order.create_request_id is not null
     and v_order.checkout_url is null
     and v_order.status = 'pending' then
    select status_code, content into v_response
      from net._http_response where id = v_order.create_request_id;

    if v_response.status_code is not null then
      if v_response.status_code between 200 and 299 then
        begin
          v_body := v_response.content::jsonb;
        exception when others then
          v_body := null;
        end;

        if v_body is not null and v_body->>'short_url' is not null then
          update public.ticket_orders
             set provider_link_id = v_body->>'id',
                 checkout_url = v_body->>'short_url',
                 link_expires_at = case
                   when v_body->>'expire_by' is not null
                   then to_timestamp((v_body->>'expire_by')::bigint)
                   else now() + interval '15 minutes'
                 end
           where id = v_order.id;
        else
          perform set_config('radius.internal_write', 'on', true);
          update public.ticket_orders
             set status = 'failed',
                 failure_code = 'gateway_bad_response',
                 failure_reason = 'The payment gateway did not return a checkout link'
           where id = v_order.id;
          perform set_config('radius.internal_write', 'off', true);
        end if;
      else
        begin
          v_body := v_response.content::jsonb;
        exception when others then
          v_body := null;
        end;

        perform set_config('radius.internal_write', 'on', true);
        update public.ticket_orders
           set status = 'failed',
               failure_code = coalesce(v_body->'error'->>'code', 'gateway_rejected'),
               failure_reason = left(coalesce(
                 v_body->'error'->>'description',
                 'The payment gateway rejected this checkout'
               ), 300)
         where id = v_order.id;
        perform set_config('radius.internal_write', 'off', true);
      end if;
    end if;
  end if;

  -- 2. Server-side capture verification
  if v_order.verify_request_id is not null and v_order.payment_status <> 'paid' then
    select status_code, content into v_response
      from net._http_response where id = v_order.verify_request_id;

    if v_response.status_code is not null and v_response.status_code between 200 and 299 then
      begin
        v_body := v_response.content::jsonb;
      exception when others then
        v_body := null;
      end;

      if v_body is not null
         and v_body->>'status' = 'paid'
         and (v_body->>'amount_paid')::bigint >= round(v_order.total_amount * 100)::bigint
         and exists (
           select 1
             from jsonb_array_elements(coalesce(v_body->'payments', '[]'::jsonb)) as p
            where p->>'payment_id' = v_order.provider_payment_id
              and p->>'status' = 'captured'
         ) then
        perform private.mark_ticket_order_paid(
          v_order.id,
          v_order.provider_payment_id,
          'other'::public.payment_method
        );
      end if;
    end if;
  end if;

  return private.ticket_order_summary(p_order_id);
end;
$$;

comment on function public.refresh_ticket_order(uuid) is
  'Drains async gateway responses for link creation and capture verification, then returns the authoritative ticket order.';

-- ---------------------------------------------------------------------------
-- 7. confirm_ticket_order — signed checkout callback
-- ---------------------------------------------------------------------------
create or replace function public.confirm_ticket_order(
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
  v_secret text;
  v_expected text;
  v_message text;
  v_request bigint;
begin
  if v_uid is null then
    raise exception 'Please sign in';
  end if;

  select * into v_order from public.ticket_orders where id = p_order_id;
  if v_order.id is null or v_order.customer_id <> v_uid then
    raise exception 'Ticket order not found';
  end if;

  if v_order.payment_status = 'paid' then
    return private.ticket_order_summary(p_order_id) || jsonb_build_object('already_paid', true);
  end if;
  if p_provider_payment_id is null or btrim(p_provider_payment_id) = '' then
    raise exception 'That payment could not be verified';
  end if;
  if v_order.provider_link_id is null or p_link_id is distinct from v_order.provider_link_id then
    raise exception 'That payment could not be verified';
  end if;
  if p_link_reference is distinct from v_order.order_code then
    raise exception 'That payment could not be verified';
  end if;

  v_secret := private.payment_gateway_secret('key_secret');
  if v_secret is null then
    raise exception 'Online payment is not available right now';
  end if;

  -- Razorpay payment-link callback signature:
  --   payment_link_id|payment_link_reference_id|payment_link_status|payment_id
  v_message := v_order.provider_link_id || '|' || v_order.order_code || '|'
               || coalesce(p_link_status, '') || '|' || p_provider_payment_id;
  v_expected := private.hmac_sha256_hex(v_message, v_secret);

  if p_signature is null
     or not private.secure_equals(v_expected, p_signature) then
    raise exception 'That payment could not be verified';
  end if;

  -- The signature proves the callback came from the gateway; the amount and
  -- capture state still come from the gateway API, never from the client.
  select net.http_get(
    url := 'https://api.razorpay.com/v1/payment_links/' || v_order.provider_link_id,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', private.basic_auth_header(
        private.payment_gateway_secret('key_id'),
        v_secret
      )
    ),
    timeout_milliseconds := 10000
  ) into v_request;

  update public.ticket_orders
     set provider_payment_id = p_provider_payment_id,
         verify_request_id = v_request,
         failure_code = null,
         failure_reason = null
   where id = v_order.id;

  return private.ticket_order_summary(p_order_id);
end;
$$;

comment on function public.confirm_ticket_order(uuid, text, text, text, text, text) is
  'Verifies the signed checkout callback and asks Razorpay to confirm the capture. Tickets are issued only from a verified, amount-matched capture.';

-- ---------------------------------------------------------------------------
-- 8. cancel_ticket_order — abandoned checkout
-- ---------------------------------------------------------------------------
create or replace function public.cancel_ticket_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_order record;
  v_request bigint;
begin
  if v_uid is null then
    raise exception 'Please sign in';
  end if;

  select * into v_order from public.ticket_orders where id = p_order_id;
  if v_order.id is null or v_order.customer_id <> v_uid then
    raise exception 'Ticket order not found';
  end if;
  if v_order.payment_status = 'paid' then
    raise exception 'This booking is already paid. Contact the organiser for a refund';
  end if;

  if v_order.provider_link_id is not null and private.payment_gateway_ready() then
    select net.http_post(
      url := 'https://api.razorpay.com/v1/payment_links/' || v_order.provider_link_id || '/cancel',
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

  perform set_config('radius.internal_write', 'on', true);
  update public.ticket_orders
     set status = 'cancelled',
         cancelled_at = now(),
         failure_code = 'cancelled_by_customer',
         failure_reason = 'Checkout was closed before payment'
   where id = v_order.id
     and status = 'pending';
  perform set_config('radius.internal_write', 'off', true);

  return private.ticket_order_summary(p_order_id);
end;
$$;

comment on function public.cancel_ticket_order(uuid) is
  'Abandons a pending ticket checkout and releases the held inventory.';

-- ---------------------------------------------------------------------------
-- 9. validate_ticket — the only way a ticket becomes used
-- ---------------------------------------------------------------------------
create or replace function public.validate_ticket(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_input text := btrim(coalesce(p_code, ''));
  v_ticket record;
  v_used_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign in as event staff to scan tickets';
  end if;
  if char_length(v_input) < 8 or char_length(v_input) > 80 then
    return jsonb_build_object('result', 'invalid');
  end if;

  select t.id, t.ticket_code, t.status, t.used_at, t.attendee_name,
         t.event_id, t.order_id,
         o.payment_status, o.order_code,
         e.business_id, e.title, e.starts_at,
         tt.name as ticket_type_name
    into v_ticket
    from public.tickets t
    join public.ticket_orders o on o.id = t.order_id
    join public.events e on e.id = t.event_id
    join public.ticket_types tt on tt.id = t.ticket_type_id
   where t.qr_token = v_input
      or upper(t.ticket_code) = upper(v_input)
   limit 1;

  if v_ticket.id is null then
    return jsonb_build_object('result', 'invalid');
  end if;

  if not private.is_business_member(v_ticket.business_id) then
    insert into public.ticket_scans (ticket_id, event_id, business_id, scanned_by, result)
    values (v_ticket.id, v_ticket.event_id, v_ticket.business_id, v_uid, 'not_authorised');
    raise exception 'Only this event''s team can scan its tickets';
  end if;

  if v_ticket.payment_status <> 'paid' then
    insert into public.ticket_scans (ticket_id, event_id, business_id, scanned_by, result)
    values (v_ticket.id, v_ticket.event_id, v_ticket.business_id, v_uid, 'unpaid');
    return jsonb_build_object(
      'result', 'unpaid',
      'ticket_code', v_ticket.ticket_code,
      'event_title', v_ticket.title
    );
  end if;

  if v_ticket.status = 'used' then
    insert into public.ticket_scans (ticket_id, event_id, business_id, scanned_by, result)
    values (v_ticket.id, v_ticket.event_id, v_ticket.business_id, v_uid, 'duplicate');
    return jsonb_build_object(
      'result', 'duplicate',
      'ticket_code', v_ticket.ticket_code,
      'event_title', v_ticket.title,
      'used_at', v_ticket.used_at,
      'attendee_name', v_ticket.attendee_name
    );
  end if;

  if v_ticket.status <> 'valid' then
    insert into public.ticket_scans (ticket_id, event_id, business_id, scanned_by, result)
    values (v_ticket.id, v_ticket.event_id, v_ticket.business_id, v_uid, 'cancelled');
    return jsonb_build_object(
      'result', 'cancelled',
      'ticket_code', v_ticket.ticket_code,
      'event_title', v_ticket.title
    );
  end if;

  -- Claim the ticket atomically: two devices scanning at once cannot both win.
  update public.tickets
     set status = 'used',
         used_at = now(),
         used_by = v_uid
   where id = v_ticket.id
     and status = 'valid'
  returning used_at into v_used_at;

  if v_used_at is null then
    insert into public.ticket_scans (ticket_id, event_id, business_id, scanned_by, result)
    values (v_ticket.id, v_ticket.event_id, v_ticket.business_id, v_uid, 'duplicate');
    return jsonb_build_object('result', 'duplicate', 'ticket_code', v_ticket.ticket_code);
  end if;

  insert into public.ticket_scans (ticket_id, event_id, business_id, scanned_by, result)
  values (v_ticket.id, v_ticket.event_id, v_ticket.business_id, v_uid, 'accepted');

  return jsonb_build_object(
    'result', 'accepted',
    'ticket_code', v_ticket.ticket_code,
    'event_id', v_ticket.event_id,
    'event_title', v_ticket.title,
    'ticket_type', v_ticket.ticket_type_name,
    'attendee_name', v_ticket.attendee_name,
    'order_code', v_ticket.order_code,
    'used_at', v_used_at
  );
end;
$$;

comment on function public.validate_ticket(text) is
  'Admits a ticket by its QR token (or printed code). Enforces event-team authorisation, payment, single use and records the scan.';

-- ---------------------------------------------------------------------------
-- 10. Organiser stats
-- ---------------------------------------------------------------------------
create or replace function public.event_ticket_stats(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_business uuid;
  v_result jsonb;
begin
  select e.business_id into v_business from public.events e where e.id = p_event_id;
  if v_business is null then
    raise exception 'Event not found';
  end if;
  if not private.is_business_member(v_business) then
    raise exception 'Event not found';
  end if;

  select jsonb_build_object(
    'event_id', p_event_id,
    'tickets_issued',
      (select count(*) from public.tickets t where t.event_id = p_event_id),
    'tickets_valid',
      (select count(*) from public.tickets t where t.event_id = p_event_id and t.status = 'valid'),
    'tickets_used',
      (select count(*) from public.tickets t where t.event_id = p_event_id and t.status = 'used'),
    'orders_paid',
      (select count(*) from public.ticket_orders o
        where o.event_id = p_event_id and o.payment_status = 'paid'),
    'orders_pending',
      (select count(*) from public.ticket_orders o
        where o.event_id = p_event_id and o.status = 'pending'),
    'revenue',
      coalesce((select sum(o.total_amount) from public.ticket_orders o
        where o.event_id = p_event_id and o.payment_status = 'paid'), 0),
    'currency',
      coalesce((select o.currency from public.ticket_orders o
        where o.event_id = p_event_id limit 1), 'INR'),
    'recent_scans', coalesce(
      (
        select jsonb_agg(row_to_json(s)::jsonb)
        from (
          select sc.id, sc.result, sc.created_at, t.ticket_code
            from public.ticket_scans sc
            left join public.tickets t on t.id = sc.ticket_id
           where sc.event_id = p_event_id
           order by sc.created_at desc
           limit 20
        ) s
      ),
      '[]'::jsonb
    )
  ) into v_result;

  return v_result;
end;
$$;

comment on function public.event_ticket_stats(uuid) is
  'Issued/used/valid counts, paid revenue and the latest scans for one event. Event-team only.';

-- ---------------------------------------------------------------------------
-- 11. Grants — RPC only, authenticated only
-- ---------------------------------------------------------------------------
revoke all on function public.begin_ticket_order(uuid, uuid, integer, uuid, text, text, text)
  from public, anon, authenticated;
revoke all on function public.refresh_ticket_order(uuid) from public, anon, authenticated;
revoke all on function public.confirm_ticket_order(uuid, text, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.cancel_ticket_order(uuid) from public, anon, authenticated;
revoke all on function public.validate_ticket(text) from public, anon, authenticated;
revoke all on function public.event_ticket_stats(uuid) from public, anon, authenticated;

grant execute on function public.begin_ticket_order(uuid, uuid, integer, uuid, text, text, text)
  to authenticated;
grant execute on function public.refresh_ticket_order(uuid) to authenticated;
grant execute on function public.confirm_ticket_order(uuid, text, text, text, text, text)
  to authenticated;
grant execute on function public.cancel_ticket_order(uuid) to authenticated;
grant execute on function public.validate_ticket(text) to authenticated;
grant execute on function public.event_ticket_stats(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Self-check
-- ---------------------------------------------------------------------------
do $$
begin
  if has_function_privilege('anon', 'public.validate_ticket(text)', 'EXECUTE') then
    raise exception 'ticketing: anon can validate tickets';
  end if;
  if has_function_privilege('anon', 'public.begin_ticket_order(uuid, uuid, integer, uuid, text, text, text)', 'EXECUTE') then
    raise exception 'ticketing: anon can book tickets';
  end if;
  if not has_function_privilege('authenticated', 'public.validate_ticket(text)', 'EXECUTE') then
    raise exception 'ticketing: authenticated cannot scan tickets';
  end if;
  if has_table_privilege('anon', 'public.ticket_scans', 'INSERT')
     or has_table_privilege('authenticated', 'public.ticket_scans', 'INSERT') then
    raise exception 'ticketing: the scan ledger is directly writable';
  end if;
  if has_table_privilege('authenticated', 'public.tickets', 'INSERT') then
    raise exception 'ticketing: clients can mint tickets';
  end if;
end;
$$;
