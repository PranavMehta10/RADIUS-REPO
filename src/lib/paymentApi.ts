/**
 * Order payment data access.
 *
 * Every call is a SECURITY DEFINER RPC: the client sends only an order id (and,
 * after the hosted checkout returns, the signed callback parameters). Amounts
 * are re-derived on the server, and nothing here can mark an order paid.
 */
import { getSupabaseClient } from './supabase';
import type {
  OrderPaymentAttempt,
  OrderPaymentStatus,
  OrderPaymentSummary,
  OrderRefundInfo,
  OrderRefundStatus,
  PaymentCallbackParams,
} from './paymentModel';

function fail(error: { message: string } | null): never {
  throw new Error(error?.message ?? 'Something went wrong');
}

function refundOf(raw: Record<string, unknown> | null | undefined): OrderRefundInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    status: (raw.status as OrderRefundStatus) ?? 'requested',
    amountMinor: Number(raw.amount_minor ?? 0),
    providerRefundId: (raw.provider_refund_id as string | null) ?? null,
    failureReason: (raw.failure_reason as string | null) ?? null,
  };
}

function attemptOf(raw: Record<string, unknown> | null | undefined): OrderPaymentAttempt | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    paymentId: String(raw.payment_id),
    state: raw.state as OrderPaymentAttempt['state'],
    amountMinor: Number(raw.amount_minor ?? 0),
    currency: String(raw.currency ?? 'INR'),
    checkoutUrl: (raw.checkout_url as string | null) ?? null,
    providerPaymentId: (raw.provider_payment_id as string | null) ?? null,
    paymentMethod: (raw.payment_method as string | null) ?? null,
    failureCode: (raw.failure_code as string | null) ?? null,
    failureReason: (raw.failure_reason as string | null) ?? null,
    linkExpiresAt: (raw.link_expires_at as string | null) ?? null,
    paidAt: (raw.paid_at as string | null) ?? null,
    createdAt: String(raw.created_at ?? ''),
    refund: refundOf(raw.refund as Record<string, unknown> | null),
  };
}

function toSummary(raw: unknown): OrderPaymentSummary {
  const payload = (raw ?? {}) as Record<string, unknown>;
  return {
    orderId: String(payload.order_id ?? ''),
    paymentStatus: (payload.payment_status as OrderPaymentStatus) ?? 'unpaid',
    paymentMethod: (payload.payment_method as string | null) ?? null,
    paymentReference: (payload.payment_reference as string | null) ?? null,
    paidAt: (payload.paid_at as string | null) ?? null,
    refundStatus: (payload.refund_status as OrderRefundStatus) ?? 'none',
    refundedAmount: Number(payload.refunded_amount ?? 0),
    amountMinor: Number(payload.amount_minor ?? 0),
    currency: String(payload.currency ?? 'INR'),
    gatewayConfigured: payload.gateway_configured === true,
    payment: attemptOf(payload.payment as Record<string, unknown> | null),
  };
}

export async function fetchOrderPayment(orderId: string): Promise<OrderPaymentSummary> {
  const { data, error } = await getSupabaseClient().rpc('get_order_payment', {
    p_order_id: orderId,
  });
  if (error) fail(error);
  return toSummary(data);
}

export async function beginOrderPayment(
  orderId: string,
  clientToken: string,
): Promise<OrderPaymentSummary> {
  const { data, error } = await getSupabaseClient().rpc('begin_order_payment', {
    p_order_id: orderId,
    p_client_token: clientToken,
  });
  if (error) fail(error);
  return toSummary(data);
}

/** Drains the gateway's async responses and returns the verified state. */
export async function refreshOrderPayment(orderId: string): Promise<OrderPaymentSummary> {
  const { data, error } = await getSupabaseClient().rpc('refresh_order_payment', {
    p_order_id: orderId,
  });
  if (error) fail(error);
  return toSummary(data);
}

/**
 * Sends the hosted checkout's signed return parameters. The database verifies
 * the HMAC and then asks Razorpay to confirm the capture — a forged callback
 * cannot mark anything paid.
 */
export async function confirmOrderPayment(
  orderId: string,
  params: PaymentCallbackParams,
): Promise<OrderPaymentSummary> {
  const { data, error } = await getSupabaseClient().rpc('confirm_order_payment', {
    p_order_id: orderId,
    p_provider_payment_id: params.paymentId,
    p_signature: params.signature,
    p_link_id: params.linkId,
    p_link_reference: params.linkReference,
    p_link_status: params.linkStatus,
  });
  if (error) fail(error);
  return toSummary(data);
}

export async function cancelOrderPayment(orderId: string): Promise<OrderPaymentSummary> {
  const { data, error } = await getSupabaseClient().rpc('cancel_order_payment', {
    p_order_id: orderId,
  });
  if (error) fail(error);
  return toSummary(data);
}

export async function requestOrderRefund(
  orderId: string,
  reason?: string | null,
): Promise<OrderPaymentSummary> {
  const { data, error } = await getSupabaseClient().rpc('request_order_refund', {
    p_order_id: orderId,
    p_reason: reason?.trim() || null,
  });
  if (error) fail(error);
  return toSummary(data);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Polls the RPC until a checkout URL exists or the attempt fails. The link is
 * created by an outbound call from Postgres, so it is never available on the
 * first response.
 */
export async function waitForCheckoutLink(
  orderId: string,
  attempts = 6,
  delayMs = 900,
): Promise<OrderPaymentSummary> {
  let summary = await refreshOrderPayment(orderId);
  for (let index = 0; index < attempts; index += 1) {
    if (summary.payment?.checkoutUrl) return summary;
    const state = summary.payment?.state;
    if (state === 'failed' || state === 'cancelled' || state === 'expired') return summary;
    await wait(delayMs);
    summary = await refreshOrderPayment(orderId);
  }
  return summary;
}

/** After the browser closes, give the webhook/verification a few seconds. */
export async function waitForPaymentSettlement(
  orderId: string,
  attempts = 5,
  delayMs = 1600,
): Promise<OrderPaymentSummary> {
  let summary = await refreshOrderPayment(orderId);
  for (let index = 0; index < attempts; index += 1) {
    if (summary.paymentStatus === 'paid' || summary.paymentStatus === 'refunded') return summary;
    const state = summary.payment?.state;
    if (state !== 'verifying' && state !== 'created') return summary;
    await wait(delayMs);
    summary = await refreshOrderPayment(orderId);
  }
  return summary;
}
