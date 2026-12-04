import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canOfferOnlineCheckout,
  canPayOrder,
  canRequestRefund,
  canRetryPayment,
  canStartNewAttempt,
  checkoutPhase,
  formatMinor,
  isCheckoutPending,
  isPaymentVerified,
  parsePaymentCallback,
  paymentBadge,
  paymentMessage,
  refundActionLabel,
  toMinor,
  transactionReference,
} from './paymentModel.ts';

/** Minimal summary factory so each test states only what it cares about. */
function summary(overrides = {}) {
  return {
    orderId: 'order-1',
    paymentStatus: 'unpaid',
    paymentMethod: null,
    paymentReference: null,
    paidAt: null,
    refundStatus: 'none',
    refundedAmount: 0,
    amountMinor: 36000,
    currency: 'INR',
    gatewayConfigured: true,
    payment: null,
    ...overrides,
  };
}

function attempt(overrides = {}) {
  return {
    paymentId: 'payment-1',
    state: 'awaiting_payment',
    amountMinor: 36000,
    currency: 'INR',
    checkoutUrl: 'https://rzp.io/i/abc',
    providerPaymentId: null,
    paymentMethod: null,
    failureCode: null,
    failureReason: null,
    linkExpiresAt: null,
    paidAt: null,
    createdAt: '2026-11-22T10:00:00.000Z',
    refund: null,
    ...overrides,
  };
}

test('minor units format as Indian rupees', () => {
  assert.equal(formatMinor(36000), '₹360.00');
  assert.equal(formatMinor(36050), '₹360.50');
  assert.equal(formatMinor(0), '₹0.00');
  assert.equal(toMinor(360), 36000);
  assert.equal(toMinor(360.555), 36056);
  assert.equal(toMinor(Number.NaN), 0);
});

test('a cancelled paid order that has not been refunded is flagged as money owed', () => {
  const badge = paymentBadge({
    paymentStatus: 'paid',
    refundStatus: 'none',
    orderStatus: 'cancelled',
  });
  assert.deepEqual(badge, { label: 'REFUND DUE', tone: 'danger' });
});

test('paid, refunding and refunded orders get distinct badges', () => {
  assert.equal(
    paymentBadge({ paymentStatus: 'paid', refundStatus: 'none', orderStatus: 'placed' }).label,
    'PAID',
  );
  assert.equal(
    paymentBadge({ paymentStatus: 'refund_pending', refundStatus: 'processing', orderStatus: 'cancelled' })
      .label,
    'REFUNDING',
  );
  assert.equal(
    paymentBadge({ paymentStatus: 'refunded', refundStatus: 'refunded', orderStatus: 'cancelled' })
      .label,
    'REFUNDED',
  );
});

test('unpaid and failed orders never look paid', () => {
  assert.equal(
    paymentBadge({ paymentStatus: 'unpaid', refundStatus: 'none', orderStatus: 'placed' }).label,
    'UNPAID',
  );
  assert.equal(
    paymentBadge({ paymentStatus: 'failed', refundStatus: 'none', orderStatus: 'placed' }).label,
    'PAYMENT FAILED',
  );
  assert.equal(isPaymentVerified('failed'), false);
  assert.equal(isPaymentVerified('unpaid'), false);
  assert.equal(isPaymentVerified('paid'), true);
});

test('online payment is offered only before a verified capture', () => {
  assert.equal(canPayOrder({ status: 'placed', paymentStatus: 'unpaid' }), true);
  assert.equal(canPayOrder({ status: 'accepted', paymentStatus: 'failed' }), true);
  assert.equal(canPayOrder({ status: 'placed', paymentStatus: 'paid' }), false);
  assert.equal(canPayOrder({ status: 'preparing', paymentStatus: 'unpaid' }), false);
  assert.equal(canPayOrder({ status: 'cancelled', paymentStatus: 'unpaid' }), false);
  assert.equal(canPayOrder({ status: 'completed', paymentStatus: 'unpaid' }), false);
});

test('checkout phases follow the attempt state', () => {
  assert.equal(checkoutPhase(null), 'idle');
  assert.equal(checkoutPhase(summary({ payment: attempt({ state: 'created' }) })), 'creating');
  assert.equal(checkoutPhase(summary({ payment: attempt({ state: 'awaiting_payment' }) })), 'awaiting');
  assert.equal(checkoutPhase(summary({ payment: attempt({ state: 'verifying' }) })), 'verifying');
  assert.equal(checkoutPhase(summary({ payment: attempt({ state: 'needs_review' }) })), 'review');
  assert.equal(checkoutPhase(summary({ payment: attempt({ state: 'failed' }) })), 'failed');
  assert.equal(
    checkoutPhase(summary({ paymentStatus: 'paid', payment: attempt({ state: 'paid' }) })),
    'paid',
  );
});

test('a pending attempt blocks a second checkout, a failed one allows a retry', () => {
  const pending = summary({ payment: attempt({ state: 'awaiting_payment' }) });
  assert.equal(isCheckoutPending(pending), true);
  assert.equal(canStartNewAttempt(pending), false);
  assert.equal(canRetryPayment(pending), false);

  const failed = summary({ payment: attempt({ state: 'failed', failureReason: 'Card declined' }) });
  assert.equal(isCheckoutPending(failed), false);
  assert.equal(canStartNewAttempt(failed), true);
  assert.equal(canRetryPayment(failed), true);
  assert.match(paymentMessage(failed), /Card declined/);
});

test('unconfigured gateway copy tells the customer to pay at the table', () => {
  const message = paymentMessage(summary({ gatewayConfigured: false }));
  assert.match(message, /online payment is not available/i);
  assert.match(message, /pay at the table/i);
  assert.doesNotMatch(message, /try again/i, 'never invite a retry that cannot work');
});

test('the checkout affordance requires a configured gateway', () => {
  assert.equal(canOfferOnlineCheckout(null, 'placed'), false);

  const ready = summary();
  assert.equal(canOfferOnlineCheckout(ready, 'placed'), true);
  assert.equal(canOfferOnlineCheckout(ready, 'accepted'), true);
  assert.equal(canOfferOnlineCheckout(ready, 'preparing'), false, 'the kitchen is already cooking');

  const open = summary({ payment: attempt({ state: 'awaiting_payment' }) });
  assert.equal(canOfferOnlineCheckout(open, 'placed'), false, 'one open attempt at a time');

  const failed = summary({ paymentStatus: 'failed', payment: attempt({ state: 'failed' }) });
  assert.equal(canOfferOnlineCheckout(failed, 'accepted'), true, 'a failed attempt can be retried');
});

test('while payments are disabled no attempt state can offer a checkout', () => {
  for (const state of [
    null,
    'created',
    'awaiting_payment',
    'verifying',
    'failed',
    'cancelled',
    'expired',
    'needs_review',
  ]) {
    const disabled = summary({
      gatewayConfigured: false,
      payment: state === null ? null : attempt({ state }),
    });
    assert.equal(
      canOfferOnlineCheckout(disabled, 'placed'),
      false,
      `${state ?? 'no attempt'} must not show a pay button while disabled`,
    );
    assert.equal(
      paymentBadge({ paymentStatus: 'unpaid', refundStatus: 'none', orderStatus: 'placed' }).label,
      'UNPAID',
      'nothing may be shown as paid while disabled',
    );
  }
});

test('a stale gateway failure is replaced by the unavailable copy', () => {
  const failed = summary({
    gatewayConfigured: false,
    paymentStatus: 'failed',
    payment: attempt({ state: 'failed', failureReason: 'Card declined' }),
  });
  assert.match(paymentMessage(failed), /online payment is not available/i);
  assert.match(paymentMessage(failed), /pay at the table/i);
  assert.doesNotMatch(paymentMessage(failed), /card declined/i);
});

test('a paid order still reads as paid after the gateway is switched off', () => {
  const paid = summary({
    gatewayConfigured: false,
    paymentStatus: 'paid',
    paymentMethod: 'upi',
    paymentReference: 'pay_123',
    payment: attempt({ state: 'paid' }),
  });
  assert.equal(checkoutPhase(paid), 'paid');
  assert.match(paymentMessage(paid), /^Paid ₹360\.00 by upi/);
  assert.equal(
    paymentBadge({ paymentStatus: 'paid', refundStatus: 'none', orderStatus: 'placed' }).label,
    'PAID',
  );
  assert.equal(canOfferOnlineCheckout(paid, 'placed'), false, 'nothing left to pay');
});

test('refunds are only offered for a cancelled captured payment', () => {
  const paid = summary({
    paymentStatus: 'paid',
    paymentMethod: 'upi',
    paymentReference: 'pay_123',
    payment: attempt({ state: 'paid' }),
  });
  assert.equal(canRequestRefund(paid, 'cancelled'), true);
  assert.equal(canRequestRefund(paid, 'placed'), false);
  assert.equal(canRequestRefund(summary(), 'cancelled'), false);
  assert.equal(
    canRequestRefund(summary({ paymentStatus: 'paid', refundStatus: 'requested' }), 'cancelled'),
    false,
  );
  assert.equal(refundActionLabel(paid), 'Refund ₹360.00');
  assert.equal(
    refundActionLabel(summary({ paymentStatus: 'refunded', refundStatus: 'refunded' })),
    'Refunded',
  );
});

test('the checkout callback parser reads Razorpay’s signed return parameters', () => {
  const url =
    'radius://payment/callback?razorpay_payment_id=pay_ABC123&razorpay_payment_link_id=plink_1' +
    '&razorpay_payment_link_reference_id=FD-1A2B3C4D-1&razorpay_payment_link_status=paid' +
    '&razorpay_signature=9f86d081884c7d659a2feaa0c55ad015';
  assert.deepEqual(parsePaymentCallback(url), {
    paymentId: 'pay_ABC123',
    signature: '9f86d081884c7d659a2feaa0c55ad015',
    linkId: 'plink_1',
    linkReference: 'FD-1A2B3C4D-1',
    linkStatus: 'paid',
  });
});

test('an incomplete callback is ignored rather than half-trusted', () => {
  assert.equal(parsePaymentCallback('radius://payment/callback'), null);
  assert.equal(
    parsePaymentCallback('radius://payment/callback?razorpay_payment_id=pay_1'),
    null,
  );
  assert.equal(
    parsePaymentCallback(
      'radius://payment/callback?razorpay_payment_id=pay_1&razorpay_payment_link_id=plink_1' +
        '&razorpay_payment_link_reference_id=FD-1-1&razorpay_signature=',
    ),
    null,
    'an empty signature must not be treated as a callback',
  );
});

test('the transaction reference prefers the verified provider id', () => {
  assert.equal(
    transactionReference(
      summary({ paymentReference: 'pay_verified', payment: attempt({ providerPaymentId: 'pay_x' }) }),
    ),
    'pay_verified',
  );
  assert.equal(
    transactionReference(summary({ payment: attempt({ providerPaymentId: 'pay_x' }) })),
    'pay_x',
  );
  assert.equal(transactionReference(null), null);
});
