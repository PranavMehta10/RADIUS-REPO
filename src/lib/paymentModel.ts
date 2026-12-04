/**
 * Dine-in order payments: pure types, labels and checkout-state rules.
 *
 * The server is the source of truth for every amount and status here. This
 * module only decides what the UI shows and which action is safe to offer, so
 * it runs under `node --test` without Supabase or React Native.
 */

import type { FoodOrderStatus, OrderTone } from './orderModel';

/** Attempt-level state written by public.order_payments. */
export type OrderPaymentState =
  | 'created'
  | 'awaiting_payment'
  | 'verifying'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'needs_review';

/** Order-level state, from public.payment_status. */
export type OrderPaymentStatus =
  | 'unpaid'
  | 'authorized'
  | 'deposit_paid'
  | 'paid'
  | 'refund_pending'
  | 'partially_refunded'
  | 'refunded'
  | 'failed';

export type OrderRefundStatus = 'none' | 'requested' | 'processing' | 'refunded' | 'failed';

export interface OrderRefundInfo {
  status: OrderRefundStatus;
  amountMinor: number;
  providerRefundId: string | null;
  failureReason: string | null;
}

export interface OrderPaymentAttempt {
  paymentId: string;
  state: OrderPaymentState;
  amountMinor: number;
  currency: string;
  checkoutUrl: string | null;
  providerPaymentId: string | null;
  paymentMethod: string | null;
  failureCode: string | null;
  failureReason: string | null;
  linkExpiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
  refund: OrderRefundInfo | null;
}

export interface OrderPaymentSummary {
  orderId: string;
  paymentStatus: OrderPaymentStatus;
  paymentMethod: string | null;
  paymentReference: string | null;
  paidAt: string | null;
  refundStatus: OrderRefundStatus;
  refundedAmount: number;
  amountMinor: number;
  currency: string;
  gatewayConfigured: boolean;
  payment: OrderPaymentAttempt | null;
}

export type CheckoutPhase =
  | 'idle'
  | 'creating'
  | 'awaiting'
  | 'verifying'
  | 'paid'
  | 'failed'
  | 'refunded'
  | 'review';

/** Gateway amounts are integer minor units; the UI never sends one back. */
export function formatMinor(amountMinor: number, currency = 'INR'): string {
  const amount = Number.isFinite(amountMinor) ? amountMinor / 100 : 0;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `₹${amount.toFixed(2)}`;
  }
}

export function toMinor(amount: number): number {
  return Math.max(0, Math.round((Number.isFinite(amount) ? amount : 0) * 100));
}

export function paymentMethodLabel(method: string | null): string {
  switch (method) {
    case 'card':
      return 'Card';
    case 'upi':
      return 'UPI';
    case 'netbanking':
      return 'Net banking';
    case 'wallet':
      return 'Wallet';
    case 'pay_at_venue':
      return 'At the table';
    default:
      return 'Online';
  }
}

export interface PaymentBadge {
  label: string;
  tone: OrderTone;
}

/**
 * One badge for a kitchen board row. A cancelled paid order that has not been
 * refunded outranks everything else: staff must see money owed, not "paid".
 */
export function paymentBadge(input: {
  paymentStatus: OrderPaymentStatus;
  refundStatus: OrderRefundStatus;
  orderStatus: FoodOrderStatus;
}): PaymentBadge {
  const refunded = input.refundStatus === 'refunded' || input.paymentStatus === 'refunded';

  if (input.orderStatus === 'cancelled' && input.paymentStatus === 'paid' && !refunded) {
    return { label: 'REFUND DUE', tone: 'danger' };
  }
  if (refunded) return { label: 'REFUNDED', tone: 'muted' };
  if (input.refundStatus === 'requested' || input.refundStatus === 'processing') {
    return { label: 'REFUNDING', tone: 'amber' };
  }
  if (input.paymentStatus === 'paid') return { label: 'PAID', tone: 'accent' };
  if (input.paymentStatus === 'failed') return { label: 'PAYMENT FAILED', tone: 'danger' };
  if (input.paymentStatus === 'refund_pending') return { label: 'REFUND DUE', tone: 'danger' };
  return { label: 'UNPAID', tone: 'muted' };
}

export function checkoutPhase(summary: OrderPaymentSummary | null): CheckoutPhase {
  if (!summary) return 'idle';
  if (summary.paymentStatus === 'refunded' || summary.refundStatus === 'refunded') return 'refunded';
  if (summary.paymentStatus === 'paid') return 'paid';
  if (summary.paymentStatus === 'refund_pending') return 'refunded';

  switch (summary.payment?.state) {
    case 'created':
      return 'creating';
    case 'awaiting_payment':
      return 'awaiting';
    case 'verifying':
      return 'verifying';
    case 'needs_review':
      return 'review';
    case 'failed':
    case 'cancelled':
    case 'expired':
      return 'failed';
    default:
      return 'idle';
  }
}

/**
 * Online payment is offered only while the kitchen can still act on it, and
 * only until a verified capture exists. Pay-at-the-table remains valid for the
 * whole order lifecycle.
 */
export function canPayOrder(input: {
  status: FoodOrderStatus;
  paymentStatus: OrderPaymentStatus;
}): boolean {
  if (input.paymentStatus === 'paid') return false;
  if (input.paymentStatus === 'refunded' || input.paymentStatus === 'refund_pending') return false;
  return input.status === 'placed' || input.status === 'accepted';
}

export function isPaymentVerified(status: OrderPaymentStatus): boolean {
  return status === 'paid';
}

/** True when a new checkout attempt would be safe (nothing is open). */
export function canStartNewAttempt(summary: OrderPaymentSummary | null): boolean {
  if (!summary) return true;
  const phase = checkoutPhase(summary);
  return phase === 'idle' || phase === 'failed';
}

/**
 * The checkout button is offered only when the server says a gateway is
 * configured, no attempt is already open, and the kitchen can still act on the
 * order. While payments are disabled this is always false, so the customer is
 * never shown a pay button that cannot work.
 */
export function canOfferOnlineCheckout(
  summary: OrderPaymentSummary | null,
  status: FoodOrderStatus,
): boolean {
  if (!summary || !summary.gatewayConfigured) return false;
  return (
    canStartNewAttempt(summary) &&
    canPayOrder({ status, paymentStatus: summary.paymentStatus })
  );
}

/** True when a previously failed/cancelled checkout can be retried. */
export function canRetryPayment(summary: OrderPaymentSummary | null): boolean {
  if (!summary) return false;
  if (summary.paymentStatus === 'paid') return false;
  const state = summary.payment?.state;
  return state === 'failed' || state === 'cancelled' || state === 'expired';
}

export function isCheckoutPending(summary: OrderPaymentSummary | null): boolean {
  const phase = checkoutPhase(summary);
  return phase === 'creating' || phase === 'awaiting' || phase === 'verifying';
}

/** Payment copy for the customer's order screen. */
export function paymentMessage(summary: OrderPaymentSummary | null): string {
  // (kept pure: every message is derived from server-provided state)
  if (!summary) return 'Payment status is loading.';

  // A disabled gateway outranks transient attempt states: the customer must be
  // told to pay at the table, never to retry a checkout that cannot open. A
  // verified payment is still reported as paid.
  const settled =
    isPaymentVerified(summary.paymentStatus) ||
    summary.paymentStatus === 'refunded' ||
    summary.paymentStatus === 'refund_pending';
  if (!summary.gatewayConfigured && !settled) {
    return 'Online payment is not available right now. Pay at the table — the restaurant will collect payment there.';
  }

  switch (checkoutPhase(summary)) {
    case 'paid':
      return `Paid ${formatMinor(summary.amountMinor, summary.currency)}${
        summary.paymentMethod ? ` by ${paymentMethodLabel(summary.paymentMethod).toLowerCase()}` : ''
      }. Your order is confirmed with the kitchen.`;
    case 'creating':
      return 'Opening a secure Razorpay checkout…';
    case 'awaiting':
      return 'Your checkout is open in the browser. Complete it there — this screen updates once the payment is verified.';
    case 'verifying':
      return 'Verifying your payment with Razorpay. This usually takes a few seconds.';
    case 'review':
      return 'Razorpay reported a payment that RADIUS could not match to this order. The restaurant will reconcile it before you are charged twice.';
    case 'failed':
      return summary.payment?.failureReason
        ? `Payment did not go through: ${summary.payment.failureReason}`
        : 'The payment did not go through. You can try again.';
    case 'refunded':
      return summary.refundStatus === 'refunded'
        ? 'Your payment has been refunded.'
        : 'A refund is on its way for this order.';
    default:
      return 'Pay securely in RADIUS to confirm this order.';
  }
}

/** Label for the refund action on a cancelled, paid order. */
export function refundActionLabel(summary: OrderPaymentSummary | null): string {
  if (!summary) return 'Request refund';
  if (summary.refundStatus === 'refunded') return 'Refunded';
  if (summary.refundStatus === 'processing') return 'Refund processing';
  if (summary.refundStatus === 'requested') return 'Refund requested';
  return `Refund ${formatMinor(summary.amountMinor, summary.currency)}`;
}

/** Only a cancelled, captured payment is refundable, and only once. */
export function canRequestRefund(
  summary: OrderPaymentSummary | null,
  status: FoodOrderStatus,
): boolean {
  if (!summary) return false;
  if (summary.paymentStatus !== 'paid') return false;
  if (status !== 'cancelled') return false;
  return summary.refundStatus === 'none' || summary.refundStatus === 'failed';
}

/** Short reference shown under the checkout: never a full card number. */
export function transactionReference(summary: OrderPaymentSummary | null): string | null {
  if (!summary) return null;
  return summary.paymentReference ?? summary.payment?.providerPaymentId ?? null;
}

export interface PaymentCallbackParams {
  paymentId: string;
  signature: string;
  linkId: string;
  linkReference: string;
  linkStatus: string;
}

/**
 * Reads Razorpay's payment-link callback parameters from the deep link the
 * hosted checkout redirects to. Parsing is all this does: the server verifies
 * the signature and then re-checks the capture with the gateway, so a tampered
 * URL cannot mark anything paid.
 */
export function parsePaymentCallback(url: string): PaymentCallbackParams | null {
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
  if (!query) return null;

  const params = new Map<string, string>();
  for (const pair of query.split('&')) {
    const [rawKey, rawValue = ''] = pair.split('=');
    if (!rawKey) continue;
    try {
      params.set(
        decodeURIComponent(rawKey),
        decodeURIComponent(rawValue.replace(/\+/g, ' ')),
      );
    } catch {
      params.set(rawKey, rawValue);
    }
  }

  const paymentId =
    params.get('razorpay_payment_id') ?? params.get('razorpay_payment_link_payment_id') ?? '';
  const signature = params.get('razorpay_signature') ?? '';
  const linkId = params.get('razorpay_payment_link_id') ?? '';
  const linkReference = params.get('razorpay_payment_link_reference_id') ?? '';
  const linkStatus = params.get('razorpay_payment_link_status') ?? '';

  // A callback without an id, a signature or the link reference cannot be
  // verified server-side, so the app treats it as no callback at all.
  if (!paymentId || !signature || !linkId || !linkReference) return null;
  return { paymentId, signature, linkId, linkReference, linkStatus };
}
