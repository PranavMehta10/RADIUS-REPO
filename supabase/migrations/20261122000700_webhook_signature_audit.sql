-- ============================================================================
-- RADIUS — 20261122000700: keep an audit row for rejected webhook signatures
-- ============================================================================
-- 20261122000400 wrote a payment_events audit row and then raised
-- 'Invalid webhook signature'. A PL/pgSQL exception rolls back everything the
-- function wrote, so that row never survived and every forged or mis-signed
-- delivery vanished without a trace.
--
-- Fix: a signature mismatch no longer raises. The function records the audit
-- row and returns a JSON outcome; the razorpay-webhook Edge Function maps
-- outcome = 'rejected_signature' back to HTTP 400, so Razorpay still sees a
-- failed delivery, keeps retrying, and settles the order once a rotated secret
-- is corrected.
--
-- The trust boundary is unchanged: this path touches no payment attempt, order
-- or refund, and the rejected body is never parsed.
--
-- Abuse control: the endpoint is public (verify_jwt = false), so an audit row
-- is keyed by a fingerprint of body + signature (a replay collapses onto one
-- row) and the table takes at most 200 rejected rows per hour.
--
-- Rollback: re-apply the public.razorpay_webhook definition from
-- 20261122000400_order_payments.sql (it raises again and loses the audit row).
-- ============================================================================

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
  v_audit_id uuid;
  v_fingerprint text;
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
    -- The fingerprint is derived from the rejected bytes, never stored raw:
    -- a webhook body can carry customer contact details.
    v_fingerprint := private.hmac_sha256_hex(
      coalesce(p_body, '') || chr(10) || coalesce(p_signature, ''),
      'radius-webhook-audit'
    );

    if (
      select count(*)
        from public.payment_events
       where event_type = 'invalid_signature'
         and received_at > now() - interval '1 hour'
    ) < 200 then
      insert into public.payment_events (event_key, event_type, outcome, detail)
      values (
        'invalid-signature:' || v_fingerprint,
        'invalid_signature',
        'rejected_signature',
        jsonb_build_object(
          'received_at', now(),
          'reason', 'HMAC mismatch',
          'body_bytes', octet_length(coalesce(p_body, '')),
          'signature_length', length(coalesce(p_signature, ''))
        )
      )
      on conflict (event_key) do nothing
      returning id into v_audit_id;
    end if;

    -- No raise: the audit row above must survive this call. The caller
    -- translates this outcome into a failed delivery.
    return jsonb_build_object(
      'event', 'invalid_signature',
      'outcome', 'rejected_signature',
      'audit_id', v_audit_id
    );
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
  'Razorpay webhook receiver. Verifies the HMAC-SHA256 over the raw body, deduplicates on event identity, and applies capture/failure/refund state. A rejected signature is recorded in payment_events and returned as outcome = rejected_signature instead of raising, so the audit row is not rolled back. Safe to retry.';

-- The webhook arrives without a JWT. Its signature is the credential.
revoke all on function public.razorpay_webhook(text, text) from public;
grant execute on function public.razorpay_webhook(text, text) to anon, authenticated;

do $$
begin
  if not has_function_privilege('anon', 'public.razorpay_webhook(text, text)', 'EXECUTE') then
    raise exception 'webhook audit fix: anon lost access to the signed webhook';
  end if;
  if has_table_privilege('anon', 'public.payment_events', 'INSERT')
     or has_table_privilege('authenticated', 'public.payment_events', 'INSERT') then
    raise exception 'webhook audit fix: payment_events became directly writable';
  end if;
end;
$$;
