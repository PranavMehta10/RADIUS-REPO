-- ============================================================================
-- RADIUS — 20261122000500: payment ownership message consistency
-- ============================================================================
-- begin_order_payment is customer-only. A signed-in non-member must not learn
-- that another customer's order exists, so it answers "Order not found" unless
-- the caller is a venue member (who gets the truthful "only the customer"
-- refusal, matching what the venue board already lets them see).
-- ============================================================================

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
    if not private.is_business_member(v_order.business_id) then
      raise exception 'Order not found';
    end if;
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
