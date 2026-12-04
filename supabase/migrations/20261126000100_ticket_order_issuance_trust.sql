-- ============================================================================
-- RADIUS — 20261126000100: ticket order issuance trust
-- ============================================================================
-- The ticket order guard was rewritten in 20261115000300 to trust only
-- service_role, but the ticketing issuer (20261122000800) still flipped an
-- order to paid through the retired `radius.internal_write` GUC. Any zero-price
-- registration therefore failed with
--   'ticket order payment and pricing fields are managed by the payment service'
-- and, because paid tiers need a live gateway, no ticket could be issued at
-- all. This migration moves both issuers onto the scoped one-shot token the
-- rest of the trusted-write program already uses (20261115000100) and lets the
-- guard consume it.
--
-- Nothing else changes: the free branch still prices server-side in the guard,
-- paid tiers still go through Razorpay, and clients still cannot write payment
-- or pricing fields.
--
-- Rollback: replace the guard's UPDATE branch with the 20261115000300 body and
-- restore the two `set_config('radius.internal_write', ...)` pairs.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. The order guard consumes the scoped payment token
-- ---------------------------------------------------------------------------
create or replace function private.protect_ticket_order_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  trusted boolean := coalesce((select auth.role()), '') = 'service_role';
  tier public.ticket_types%rowtype;
  available integer;
  is_customer boolean;
  is_manager boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.customer_id := (select auth.uid());
      new.status := 'pending';
      new.payment_status := 'unpaid';
      new.payment_method := null;
      new.payment_reference := null;
      new.paid_at := null;
      new.cancelled_at := null;
      new.refund_status := 'none';
      new.refund_amount := 0;
      new.refunded_at := null;

      if not private.is_event_public(new.event_id) then
        raise exception 'tickets are only available for published events';
      end if;
    end if;

    select * into tier
    from public.ticket_types
    where id = new.ticket_type_id and event_id = new.event_id
    for update;

    if not found then
      raise exception 'ticket type does not belong to this event';
    end if;
    if not trusted and not tier.is_active then
      raise exception 'this ticket type is not on sale';
    end if;
    if not trusted and (tier.sales_start_at is not null and now() < tier.sales_start_at) then
      raise exception 'ticket sales have not started';
    end if;
    if not trusted and (tier.sales_end_at is not null and now() >= tier.sales_end_at) then
      raise exception 'ticket sales have ended';
    end if;
    if not trusted and new.quantity > tier.per_order_limit then
      raise exception 'at most % tickets can be bought per order', tier.per_order_limit;
    end if;

    available := tier.quantity_total - tier.quantity_sold;
    if new.quantity > available then
      raise exception 'only % tickets remain for this tier', available;
    end if;

    if not trusted then
      new.unit_price := tier.price;
      new.currency := tier.currency;
      new.subtotal := round(tier.price * new.quantity, 2);
      new.fees := 0;
      new.total_amount := new.subtotal;
    end if;

    perform private.mark_trusted_write('tickettypes:inventory');
    update public.ticket_types
       set quantity_sold = quantity_sold + new.quantity
     where id = new.ticket_type_id;

    return new;
  end if;

  -- UPDATE
  if new.event_id is distinct from old.event_id
     or new.ticket_type_id is distinct from old.ticket_type_id
     or new.customer_id is distinct from old.customer_id
     or new.order_code is distinct from old.order_code
     or new.created_at is distinct from old.created_at then
    raise exception 'ticket order identity fields cannot be changed';
  end if;

  -- Issuance marks one scoped token per transaction; consuming it here is the
  -- only way a payment state can change without service_role.
  if not trusted then
    trusted := private.is_trusted_write('ticketorders:payments');
  end if;

  is_customer := old.customer_id = (select auth.uid());
  is_manager := private.is_business_member(
    (select e.business_id from public.events e where e.id = old.event_id),
    array['owner', 'manager']::public.membership_role[]
  );

  if not trusted then
    if new.unit_price is distinct from old.unit_price
       or new.subtotal is distinct from old.subtotal
       or new.fees is distinct from old.fees
       or new.total_amount is distinct from old.total_amount
       or new.currency is distinct from old.currency
       or new.payment_status is distinct from old.payment_status
       or new.payment_method is distinct from old.payment_method
       or new.payment_reference is distinct from old.payment_reference
       or new.paid_at is distinct from old.paid_at
       or new.refund_status is distinct from old.refund_status
       or new.refund_amount is distinct from old.refund_amount
       or new.refunded_at is distinct from old.refunded_at then
      raise exception 'ticket order payment and pricing fields are managed by the payment service';
    end if;

    if new.quantity is distinct from old.quantity then
      raise exception 'ticket quantity cannot be changed; cancel and rebook instead';
    end if;

    if not is_customer and not is_manager then
      raise exception 'only the customer or a venue manager can change this order';
    end if;

    if new.status is distinct from old.status then
      if not (old.status = 'pending' and new.status = 'cancelled') then
        raise exception 'orders can only be cancelled while pending; refunds are handled by the payment service';
      end if;
    end if;
  end if;

  if new.status = 'cancelled' and new.cancelled_at is null then
    new.cancelled_at := now();
  end if;

  if old.status in ('pending', 'paid')
     and new.status in ('cancelled', 'refunded', 'failed') then
    perform private.mark_trusted_write('tickettypes:inventory');
    update public.ticket_types
       set quantity_sold = greatest(quantity_sold - old.quantity, 0)
     where id = old.ticket_type_id;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Verified payment: mint the token, then mark the order paid
-- ---------------------------------------------------------------------------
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
  perform private.mark_trusted_write('ticketorders:payments');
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

  perform private.issue_tickets(p_order_id);
end;
$$;

revoke all on function private.mark_ticket_order_paid(uuid, text, public.payment_method)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Free registration: mint the token, then mark the zero-price order paid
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
    perform private.mark_trusted_write('ticketorders:payments');
    update public.ticket_orders
       set status = 'paid', payment_status = 'paid', paid_at = now()
     where id = v_order.id;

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

revoke all on function public.begin_ticket_order(uuid, uuid, integer, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.begin_ticket_order(uuid, uuid, integer, uuid, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Self-check — clients still cannot mint or pay for tickets themselves
-- ---------------------------------------------------------------------------
do $$
begin
  if has_function_privilege('anon', 'public.begin_ticket_order(uuid, uuid, integer, uuid, text, text, text)', 'EXECUTE') then
    raise exception 'ticketing: anon can book tickets';
  end if;
  if has_function_privilege('authenticated', 'private.mark_ticket_order_paid(uuid, text, public.payment_method)', 'EXECUTE') then
    raise exception 'ticketing: clients can mark orders paid';
  end if;
  if has_function_privilege('authenticated', 'private.mark_trusted_write(text)', 'EXECUTE') then
    raise exception 'ticketing: clients can mint trust tokens';
  end if;
end
$$;
