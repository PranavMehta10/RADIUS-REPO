import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addToCart,
  canCustomerCancel,
  cartQuantityFor,
  cartTotals,
  clampQuantity,
  isOrderActive,
  newOrderToken,
  nextStaffActions,
  setCartQuantity,
  statusLabel,
  statusMessage,
  statusStep,
  statusTone,
  toOrderPayload,
  validateCart,
} from './orderModel.ts';

const sections = [
  {
    id: 's1',
    title: 'Small plates',
    description: null,
    items: [
      { id: 'a', name: 'Burrata', description: null, price: 420, available: true, signature: false },
      { id: 'b', name: 'Truffle arancini', description: null, price: 380, available: false, signature: true },
    ],
  },
  {
    id: 's2',
    title: 'Pasta',
    description: null,
    items: [
      { id: 'c', name: 'Cacio e pepe', description: null, price: 520, available: true, signature: false },
    ],
  },
];

test('cart merges the same dish and note, and keeps different notes apart', () => {
  let lines = addToCart([], sections[0].items[0]);
  lines = addToCart(lines, sections[0].items[0], { quantity: 2 });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].quantity, 3);

  lines = addToCart(lines, sections[0].items[0], { note: 'No chilli' });
  assert.equal(lines.length, 2);
  assert.equal(cartQuantityFor(lines, 'a'), 4);
  assert.equal(cartTotals(lines).itemCount, 4);
});

test('cart total is price times quantity and never trusts a client total', () => {
  const lines = addToCart(addToCart([], sections[0].items[0], { quantity: 2 }), sections[1].items[0]);
  assert.deepEqual(cartTotals(lines), { itemCount: 3, total: 420 * 2 + 520 });
});

test('quantity is clamped to the database bounds and zero removes a line', () => {
  assert.equal(clampQuantity(0), 1);
  assert.equal(clampQuantity(99), 20);
  const lines = addToCart([], sections[0].items[0], { quantity: 4 });
  assert.deepEqual(setCartQuantity(lines, 'a::', 0), []);
  assert.equal(setCartQuantity(lines, 'a::', 40)[0].quantity, 20);
});

test('validateCart refuses empty, unavailable and unknown dishes', () => {
  assert.match(validateCart([], sections) ?? '', /Add at least one dish/);

  const unavailable = [
    { menuItemId: 'b', name: 'Truffle arancini', price: 380, quantity: 1, note: '' },
  ];
  assert.match(validateCart(unavailable, sections) ?? '', /unavailable/);

  const gone = [
    { menuItemId: 'zz', name: 'Removed dish', price: 100, quantity: 1, note: '' },
  ];
  assert.match(validateCart(gone, sections) ?? '', /no longer on this menu/);
});

test('order payload carries only ids, quantities and notes', () => {
  const lines = addToCart([], sections[0].items[0], { quantity: 2, note: '  Extra lemon  ' });
  assert.deepEqual(toOrderPayload(lines), [
    { menu_item_id: 'a', quantity: 2, note: 'Extra lemon' },
  ]);
});

test('customer-facing status copy and tone are stable', () => {
  assert.equal(statusLabel('placed'), 'SENT TO KITCHEN');
  assert.equal(statusTone('preparing'), 'amber');
  assert.equal(statusTone('cancelled'), 'danger');
  assert.match(statusMessage('ready', 'Bombay Canteen'), /ready at Bombay Canteen/);
  assert.equal(statusStep('placed'), 0);
  assert.equal(statusStep('completed'), 4);
  assert.equal(statusStep('cancelled'), -1);
});

test('customers can cancel only before the kitchen starts cooking', () => {
  assert.equal(canCustomerCancel('placed'), true);
  assert.equal(canCustomerCancel('accepted'), true);
  assert.equal(canCustomerCancel('preparing'), false);
  assert.equal(canCustomerCancel('ready'), false);
});

test('venue transitions only move forward and end at completed or cancelled', () => {
  assert.deepEqual(
    nextStaffActions('placed').map((action) => action.status),
    ['accepted', 'cancelled'],
  );
  assert.deepEqual(
    nextStaffActions('preparing').map((action) => action.status),
    ['ready'],
  );
  assert.deepEqual(
    nextStaffActions('ready').map((action) => action.status),
    ['completed'],
  );
  assert.deepEqual(nextStaffActions('completed'), []);
  assert.deepEqual(nextStaffActions('cancelled'), []);
  assert.equal(isOrderActive('ready'), true);
  assert.equal(isOrderActive('completed'), false);
});

test('idempotency tokens are unique UUID-shaped values', () => {
  const first = newOrderToken();
  const second = newOrderToken();
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(first, second);
});
