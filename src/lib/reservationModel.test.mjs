import assert from 'node:assert/strict';
import test from 'node:test';

import {
  availabilityMessage,
  canCustomerCancel,
  cancellationRuleCopy,
  formatSlotLabel,
  isUpcomingReservation,
  localIsoDate,
  minutesUntilReservation,
  newClientToken,
  nextReservationDays,
  statusLabel,
  statusTone,
  toAvailability,
  toReservation,
} from './reservationModel.ts';

test('statuses have customer-facing labels and tones', () => {
  assert.equal(statusLabel('pending'), 'AWAITING CONFIRMATION');
  assert.equal(statusLabel('confirmed'), 'CONFIRMED');
  assert.equal(statusLabel('declined'), 'NOT ACCEPTED');
  assert.equal(statusLabel('no_show'), 'NO SHOW');
  assert.equal(statusTone('confirmed'), 'accent');
  assert.equal(statusTone('pending'), 'amber');
  assert.equal(statusTone('declined'), 'danger');
  assert.equal(statusTone('completed'), 'muted');
});

test('slot labels convert 24h times without library drift', () => {
  assert.equal(formatSlotLabel('19:00'), '7:00 PM');
  assert.equal(formatSlotLabel('12:30'), '12:30 PM');
  assert.equal(formatSlotLabel('00:15'), '12:15 AM');
  assert.equal(formatSlotLabel('09:05'), '9:05 AM');
  assert.equal(formatSlotLabel('19:00:00'), '7:00 PM');
});

test('availability payload maps to safe defaults and never invents slots', () => {
  const empty = toAvailability(null);
  assert.equal(empty.available, false);
  assert.deepEqual(empty.slots, []);
  assert.equal(empty.maxPartySize, 8);

  const partial = toAvailability({ available: true, slots: [], max_party_size: 4 });
  assert.equal(partial.available, true);
  assert.equal(partial.maxPartySize, 4);
  assert.deepEqual(partial.slots, []);
  assert.equal(partial.autoConfirm, false);
});

test('availability reasons have honest copy', () => {
  assert.match(availabilityMessage('not_accepting') ?? '', /not accepting/i);
  assert.match(availabilityMessage('hours_unavailable') ?? '', /opening hours/i);
  assert.equal(availabilityMessage(null), null);
  assert.match(availabilityMessage('something_new') ?? '', /not available/i);
});

test('upcoming days start today and are local dates', () => {
  const anchor = new Date(2026, 10, 21, 15, 30);
  const days = nextReservationDays(3, anchor);
  assert.deepEqual(
    days.map((day) => day.iso),
    ['2026-11-21', '2026-11-22', '2026-11-23'],
  );
  assert.equal(localIsoDate(new Date(2026, 0, 5)), '2026-01-05');
});

test('minutes until a reservation uses local wall time', () => {
  const now = new Date(2026, 10, 21, 18, 0, 0);
  assert.equal(minutesUntilReservation({ date: '2026-11-21', time: '19:00' }, now), 60);
  assert.equal(minutesUntilReservation({ date: '2026-11-21', time: '17:00' }, now), -60);
});

test('cancellation rules: pending is free, confirmed respects the cutoff', () => {
  const now = new Date(2026, 10, 21, 18, 0, 0);
  assert.equal(canCustomerCancel({ status: 'pending', date: '2026-11-21', time: '20:00' }, 120, now), true);
  assert.equal(canCustomerCancel({ status: 'confirmed', date: '2026-11-21', time: '20:00' }, 120, now), true);
  assert.equal(canCustomerCancel({ status: 'confirmed', date: '2026-11-21', time: '19:00' }, 120, now), false);
  assert.equal(canCustomerCancel({ status: 'confirmed', date: '2026-11-21', time: '18:00' }, 0, now), false);
  assert.equal(canCustomerCancel({ status: 'completed', date: '2026-11-21', time: '20:00' }, 0, now), false);
  assert.equal(canCustomerCancel({ status: 'cancelled', date: '2026-11-21', time: '20:00' }, 0, now), false);
});

test('cancellation copy names the window', () => {
  assert.equal(cancellationRuleCopy(120), 'Cancel at least 2 hours before your table.');
  assert.equal(cancellationRuleCopy(60), 'Cancel at least 1 hour before your table.');
  assert.equal(cancellationRuleCopy(90), 'Cancel at least 90 minutes before your table.');
  assert.equal(cancellationRuleCopy(0), 'You can cancel this table up to the start time.');
});

test('upcoming includes pending, confirmed and seated but not closed states', () => {
  const now = new Date(2026, 10, 21, 12, 0, 0);
  assert.equal(isUpcomingReservation({ status: 'pending', date: '2026-11-22', time: '19:00' }, now), true);
  assert.equal(isUpcomingReservation({ status: 'seated', date: '2026-11-21', time: '12:00' }, now), true);
  assert.equal(isUpcomingReservation({ status: 'cancelled', date: '2026-11-22', time: '19:00' }, now), false);
  assert.equal(isUpcomingReservation({ status: 'no_show', date: '2026-11-22', time: '19:00' }, now), false);
});

test('rows map to reservations with real business names and no invented data', () => {
  const reservation = toReservation({
    id: 'b1',
    reference: 'RAD-ABC12345',
    business_id: 'biz-1',
    status: 'confirmed',
    party_size: 4,
    booking_date: '2026-11-22',
    booking_time: '19:30:00',
    duration_minutes: 90,
    occasion: null,
    special_requests: null,
    contact_name: 'Staging Guest',
    contact_phone: '+91 90000 00002',
    decision_note: null,
    cancellation_reason: null,
    created_at: '2026-11-21T10:00:00Z',
    confirmed_at: '2026-11-21T10:05:00Z',
    cancelled_at: null,
    businesses: { name: 'UI Onboarding Kitchen', cover_path: null },
  });

  assert.equal(reservation.time, '19:30');
  assert.equal(reservation.businessName, 'UI Onboarding Kitchen');
  assert.equal(reservation.status, 'confirmed');
  assert.equal(reservation.partySize, 4);
});

test('unknown statuses fall back to pending instead of inventing confirmation', () => {
  const reservation = toReservation({
    id: 'b2',
    reference: 'RAD-XYZ',
    business_id: 'biz-1',
    status: 'something_else',
    party_size: 2,
    booking_date: '2026-11-22',
    booking_time: '19:00:00',
    duration_minutes: 60,
    occasion: null,
    special_requests: null,
    contact_name: 'A',
    contact_phone: '123456',
    cancellation_reason: null,
    created_at: '2026-11-21T10:00:00Z',
    confirmed_at: null,
    cancelled_at: null,
    businesses: null,
  });
  assert.equal(reservation.status, 'pending');
  assert.equal(reservation.businessName, 'Restaurant');
});

test('idempotency tokens are unique UUID-shaped values', () => {
  const first = newClientToken();
  const second = newClientToken();
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(first, second);
});
