import assert from 'node:assert/strict';
import test from 'node:test';

import {
  bookingReference,
  canSelectTier,
  clampQuantity,
  eventPhase,
  formatMoney,
  fromPriceOf,
  isFreeTier,
  maxQuantityFor,
  qrValueFor,
  remainingTickets,
  scanResultCopy,
  sortTicketTypes,
  ticketOrderPhase,
  ticketStatusLabel,
  ticketTypeState,
  ticketsIssuedFor,
} from './eventModel.ts';

const NOW = new Date('2026-11-22T10:00:00.000Z');

function tier(overrides = {}) {
  return {
    id: 'tier-1',
    name: 'General',
    description: null,
    price: 500,
    currency: 'INR',
    quantityTotal: 100,
    quantitySold: 10,
    perOrderLimit: 4,
    isActive: true,
    salesStartAt: null,
    salesEndAt: null,
    position: 0,
    ...overrides,
  };
}

function ticket(overrides = {}) {
  return {
    id: 'ticket-1',
    ticketCode: 'RDS-ABCDEF123456',
    status: 'valid',
    attendeeName: 'Asha',
    qrToken: 'a'.repeat(64),
    issuedAt: '2026-11-20T10:00:00.000Z',
    usedAt: null,
    ...overrides,
  };
}

function order(overrides = {}) {
  return {
    orderId: 'order-1',
    orderCode: 'TKT-1A2B3C4D5E6F',
    eventId: 'event-1',
    ticketTypeId: 'tier-1',
    ticketTypeName: 'General',
    quantity: 2,
    unitPrice: 500,
    totalAmount: 1000,
    currency: 'INR',
    status: 'pending',
    paymentStatus: 'unpaid',
    paymentReference: null,
    checkoutUrl: null,
    linkExpiresAt: null,
    failureCode: null,
    failureReason: null,
    paidAt: null,
    refundStatus: 'none',
    gatewayConfigured: true,
    event: null,
    tickets: [],
    ...overrides,
  };
}

test('money and free tiers read clearly', () => {
  assert.equal(formatMoney(500), '₹500');
  assert.equal(formatMoney(1250.5), '₹1,250.50');
  assert.equal(isFreeTier({ price: 0 }), true);
  assert.equal(isFreeTier({ price: 500 }), false);
});

test('sale state respects the window, pause and stock', () => {
  assert.equal(ticketTypeState(tier(), NOW), 'on_sale');
  assert.equal(ticketTypeState(tier({ isActive: false }), NOW), 'inactive');
  assert.equal(ticketTypeState(tier({ quantitySold: 100 }), NOW), 'sold_out');
  assert.equal(
    ticketTypeState(tier({ salesStartAt: '2026-12-01T00:00:00.000Z' }), NOW),
    'not_started',
  );
  assert.equal(ticketTypeState(tier({ salesEndAt: '2026-11-01T00:00:00.000Z' }), NOW), 'ended');

  assert.equal(canSelectTier(tier(), NOW), true);
  assert.equal(canSelectTier(tier({ quantitySold: 100 }), NOW), false);
  assert.equal(canSelectTier(tier({ isActive: false }), NOW), false);
});

test('quantity is capped by stock and the per-order limit', () => {
  assert.equal(remainingTickets(tier()), 90);
  assert.equal(maxQuantityFor(tier()), 4);
  assert.equal(maxQuantityFor(tier({ quantityTotal: 12, quantitySold: 10 })), 2);
  assert.equal(maxQuantityFor(tier({ quantityTotal: 10, quantitySold: 10 })), 0);

  assert.equal(clampQuantity(9, tier()), 4);
  assert.equal(clampQuantity(0, tier()), 1);
  assert.equal(clampQuantity(2, tier()), 2);
  assert.equal(clampQuantity(5, tier({ quantityTotal: 10, quantitySold: 8 })), 2);
  assert.equal(clampQuantity(1, tier({ quantityTotal: 10, quantitySold: 10 })), 0);
});

test('tiers sort sellable and cheapest first, and "from" ignores closed tiers', () => {
  const soldOut = tier({ id: 'sold', quantityTotal: 5, quantitySold: 5, price: 100 });
  const expensive = tier({ id: 'vip', price: 2000, position: 1 });
  const cheap = tier({ id: 'early', price: 300, position: 2 });

  const sorted = sortTicketTypes([soldOut, expensive, cheap], NOW);
  assert.deepEqual(
    sorted.map((row) => row.id),
    ['early', 'vip', 'sold'],
  );
  assert.equal(fromPriceOf([soldOut, expensive, cheap]), 300);
  assert.equal(fromPriceOf([soldOut]), 0, 'a closed tier is not advertised as a price');
});

test('event phase separates drafts, upcoming, live and finished events', () => {
  assert.equal(
    eventPhase({ status: 'draft', startsAt: '2026-12-01T18:00:00.000Z', endsAt: null }, NOW),
    'draft',
  );
  assert.equal(
    eventPhase({ status: 'published', startsAt: '2026-12-01T18:00:00.000Z', endsAt: null }, NOW),
    'scheduled',
  );
  assert.equal(
    eventPhase({ status: 'published', startsAt: '2026-11-22T09:00:00.000Z', endsAt: null }, NOW),
    'live',
  );
  assert.equal(
    eventPhase(
      { status: 'published', startsAt: '2026-11-01T09:00:00.000Z', endsAt: '2026-11-01T12:00:00.000Z' },
      NOW,
    ),
    'ended',
  );
  assert.equal(
    eventPhase({ status: 'cancelled', startsAt: '2026-12-01T18:00:00.000Z', endsAt: null }, NOW),
    'cancelled',
  );
});

test('a ticket order moves through creating, paying, paid and failed', () => {
  assert.equal(ticketOrderPhase(null), 'idle');
  assert.equal(ticketOrderPhase(order()), 'creating');
  assert.equal(ticketOrderPhase(order({ checkoutUrl: 'https://rzp.io/i/x' })), 'paying');
  assert.equal(
    ticketOrderPhase(
      order({ checkoutUrl: 'https://rzp.io/i/x', paymentReference: 'pay_1' }),
    ),
    'verifying',
  );
  assert.equal(
    ticketOrderPhase(order({ status: 'paid', paymentStatus: 'paid' })),
    'paid',
  );
  assert.equal(ticketOrderPhase(order({ status: 'failed' })), 'failed');
  assert.equal(ticketOrderPhase(order({ status: 'cancelled' })), 'failed');
});

test('a paid order must carry a ticket per person', () => {
  const paid = order({ status: 'paid', paymentStatus: 'paid' });
  assert.equal(ticketsIssuedFor(paid), false, 'paid with no tickets is never shown as complete');
  assert.equal(ticketsIssuedFor({ ...paid, tickets: [ticket({ id: 'a' })] }), false);
  assert.equal(
    ticketsIssuedFor({ ...paid, tickets: [ticket({ id: 'a' }), ticket({ id: 'b' })] }),
    true,
  );
  assert.equal(
    ticketsIssuedFor({ ...order(), tickets: [ticket({ id: 'a' }), ticket({ id: 'b' })] }),
    false,
    'unpaid tickets never count as issued',
  );
});

test('the QR carries the opaque token, and scan copy is unambiguous', () => {
  const issued = ticket();
  assert.equal(qrValueFor(issued), issued.qrToken);
  assert.notEqual(qrValueFor(issued), issued.ticketCode);

  assert.equal(scanResultCopy('accepted').good, true);
  assert.match(scanResultCopy('duplicate').title, /Already scanned/i);
  assert.match(scanResultCopy('duplicate').message, /already used/i);
  assert.equal(scanResultCopy('duplicate').good, false);
  assert.match(scanResultCopy('unpaid').message, /do not admit/i);
  assert.match(scanResultCopy('invalid').title, /Not a RADIUS ticket/i);
});

test('booking references and ticket labels are stable', () => {
  assert.equal(bookingReference(order()), 'TKT-1A2B3C4D5E6F');
  assert.equal(ticketStatusLabel('valid'), 'Valid');
  assert.equal(ticketStatusLabel('used'), 'Used');
  assert.equal(ticketStatusLabel('refunded'), 'Refunded');
});
