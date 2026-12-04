-- ============================================================================
-- RADIUS — 20261122000600: poll the gateway for pending checkout links
-- ============================================================================
-- The hosted checkout returns to the app through a URL that Razorpay controls,
-- and the webhook can be delayed or (before it is configured) absent. Neither
-- is proof of payment, but both can be late. This migration lets the customer's
-- own order screen ask Razorpay directly what happened:
--
--   refresh_order_payment(order)
--     created          -> collect the link that pg_net requested
--     awaiting_payment -> (customer only, at most every 15s) GET the link,
--                         capture state/amount from Razorpay, never the client
--     verifying        -> collect that GET and apply the verified capture
--
-- A capture still only lands through private.apply_payment_capture, which
-- re-checks the amount against the stored order total and is idempotent.
-- ============================================================================

alter table public.order_payments
  add column last_checked_at timestamptz;

comment on column public.order_payments.last_checked_at is
  'Last time the customer app asked the gateway about this attempt. Rate-limits verification calls.';

create or replace function public.refresh_order_payment(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.food_orders;
  v_is_customer boolean;
  v_payment record;
  v_refund record;
  v_response record;
  v_body jsonb;
  v_error text;
  v_provider_payment text;
  v_latest_payment text;
  v_request bigint;
begin
  v_order := private.require_payment_viewer(p_order_id);
  v_is_customer := v_order.customer_id = (select auth.uid());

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

  -- 2. Ask the gateway about a pending checkout (customer-initiated polling).
  --    Rate-limited so refreshing the screen cannot hammer the API.
  select * into v_payment from public.order_payments where id = v_payment.id;
  if v_payment.state = 'awaiting_payment'
     and v_payment.provider_link_id is not null
     and v_is_customer
     and private.payment_gateway_ready()
     and (v_payment.last_checked_at is null
          or v_payment.last_checked_at < now() - interval '15 seconds') then
    select net.http_get(
      url := 'https://api.razorpay.com/v1/payment_links/' || v_payment.provider_link_id,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', private.basic_auth_header(
          private.payment_gateway_secret('key_id'),
          private.payment_gateway_secret('key_secret')
        )
      ),
      timeout_milliseconds := 10000
    ) into v_request;

    update public.order_payments
       set state = 'verifying',
           verify_request_id = v_request,
           last_checked_at = now()
     where id = v_payment.id;

    select * into v_payment from public.order_payments where id = v_payment.id;
  end if;

  -- 3. Read the gateway's answer
  if v_payment.state = 'verifying' and v_payment.verify_request_id is not null then
    select status_code, content into v_response
      from net._http_response where id = v_payment.verify_request_id;

    if v_response.status_code is not null and v_response.status_code between 200 and 299 then
      begin
        v_body := v_response.content::jsonb;
      exception when others then
        v_body := null;
      end;

      if v_body is not null then
        v_provider_payment := coalesce(
          v_payment.provider_payment_id,
          v_body->'payments'->0->>'payment_id'
        );
        v_latest_payment := v_body->'payments'->0->>'payment_id';

        if v_body->>'status' = 'paid'
           and (v_body->>'amount_paid')::bigint = v_payment.amount_minor
           and v_provider_payment is not null
           and exists (
             select 1
               from jsonb_array_elements(coalesce(v_body->'payments', '[]'::jsonb)) as p
              where p->>'payment_id' = v_provider_payment
                and p->>'status' = 'captured'
           ) then
          perform private.apply_payment_capture(
            v_payment.id,
            v_provider_payment,
            (v_body->>'amount_paid')::bigint,
            'other'::public.payment_method
          );
        elsif v_body->>'status' <> 'paid' then
          -- Still unpaid at the gateway: keep the attempt open so the customer
          -- can finish the checkout or retry, and clear the transient check.
          update public.order_payments
             set state = 'awaiting_payment',
                 verify_request_id = null,
                 failure_code = null,
                 failure_reason = null
           where id = v_payment.id;
        end if;
      end if;
    elsif v_response.status_code between 400 and 499 then
      update public.order_payments
         set state = 'awaiting_payment',
             verify_request_id = null,
             failure_code = null,
             failure_reason = null
       where id = v_payment.id;
    end if;
  end if;

  -- 4. Refund response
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
  'Drains pg_net responses, asks Razorpay about a pending checkout, applies a verified capture and projects refund state. Never trusts client data.';
