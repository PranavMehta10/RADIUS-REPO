/**
 * Pure dine-in ordering model: menu/cart types, cart arithmetic, availability
 * validation, status copy and venue-side transition rules. No Supabase or
 * React Native imports, so it runs under `node --test`.
 */

export type FoodOrderStatus =
  | 'placed'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'completed'
  | 'cancelled';

export type OrderTone = 'accent' | 'amber' | 'muted' | 'danger';

export interface OrderMenuItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  available: boolean;
  signature: boolean;
}

export interface OrderMenuSection {
  id: string;
  title: string;
  description: string | null;
  items: OrderMenuItem[];
}

export interface CartLine {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  /** Kitchen instruction for this line, trimmed to 140 chars. */
  note: string;
}

export interface FoodOrderLine {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  note: string | null;
}

export type FoodOrderPaymentStatus =
  | 'unpaid'
  | 'authorized'
  | 'deposit_paid'
  | 'paid'
  | 'refund_pending'
  | 'partially_refunded'
  | 'refunded'
  | 'failed';

export type FoodOrderRefundStatus = 'none' | 'requested' | 'processing' | 'refunded' | 'failed';

export interface FoodOrder {
  id: string;
  reference: string;
  businessId: string;
  businessName: string;
  status: FoodOrderStatus;
  lines: FoodOrderLine[];
  itemCount: number;
  total: number;
  currency: string;
  note: string | null;
  cancellationReason: string | null;
  /** Server-managed: only a verified gateway capture makes this 'paid'. */
  paymentStatus: FoodOrderPaymentStatus;
  paymentMethod: string | null;
  paymentReference: string | null;
  paidAt: string | null;
  refundStatus: FoodOrderRefundStatus;
  refundedAmount: number;
  createdAt: string;
  acceptedAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
}

export const ACTIVE_ORDER_STATUSES: FoodOrderStatus[] = ['placed', 'accepted', 'preparing', 'ready'];

const STATUS_COPY: Record<FoodOrderStatus, string> = {
  placed: 'SENT TO KITCHEN',
  accepted: 'ACCEPTED',
  preparing: 'BEING PREPARED',
  ready: 'READY',
  completed: 'COMPLETED',
  cancelled: 'CANCELLED',
};

export function statusLabel(status: FoodOrderStatus): string {
  return STATUS_COPY[status] ?? String(status).toUpperCase();
}

export function statusTone(status: FoodOrderStatus): OrderTone {
  switch (status) {
    case 'accepted':
    case 'ready':
      return 'accent';
    case 'placed':
    case 'preparing':
      return 'amber';
    case 'cancelled':
      return 'danger';
    default:
      return 'muted';
  }
}

/** One customer-facing sentence for the current status. */
export function statusMessage(status: FoodOrderStatus, businessName: string): string {
  switch (status) {
    case 'placed':
      return `Sent to ${businessName}. The kitchen has not accepted it yet.`;
    case 'accepted':
      return `${businessName} accepted your order and will start cooking shortly.`;
    case 'preparing':
      return `${businessName} is preparing your order now.`;
    case 'ready':
      return `Your order is ready at ${businessName}.`;
    case 'completed':
      return 'This order is complete.';
    case 'cancelled':
      return 'This order was cancelled.';
    default:
      return '';
  }
}

export function isOrderActive(status: FoodOrderStatus): boolean {
  return ACTIVE_ORDER_STATUSES.includes(status);
}

/** Progress position for the customer timeline, or -1 when cancelled. */
export function statusStep(status: FoodOrderStatus): number {
  if (status === 'cancelled') return -1;
  return ['placed', 'accepted', 'preparing', 'ready', 'completed'].indexOf(status);
}

export function canCustomerCancel(status: FoodOrderStatus): boolean {
  return status === 'placed' || status === 'accepted';
}

export interface StaffAction {
  status: Exclude<FoodOrderStatus, 'placed'>;
  label: string;
  tone: 'primary' | 'secondary' | 'danger';
}

/** The venue may only move an order forward along its lifecycle. */
export function nextStaffActions(status: FoodOrderStatus): StaffAction[] {
  switch (status) {
    case 'placed':
      return [
        { status: 'accepted', label: 'Accept order', tone: 'primary' },
        { status: 'cancelled', label: 'Decline', tone: 'danger' },
      ];
    case 'accepted':
      return [
        { status: 'preparing', label: 'Start preparing', tone: 'primary' },
        { status: 'cancelled', label: 'Cancel', tone: 'danger' },
      ];
    case 'preparing':
      return [{ status: 'ready', label: 'Mark ready', tone: 'primary' }];
    case 'ready':
      return [{ status: 'completed', label: 'Complete', tone: 'secondary' }];
    default:
      return [];
  }
}

export function cartLineKey(menuItemId: string, note: string): string {
  return `${menuItemId}::${note.trim().toLowerCase()}`;
}

/**
 * Adds a dish, merging with an existing line that has the same dish and the
 * same note. Quantity is capped at 20 per line, matching the database check.
 */
export function addToCart(
  lines: CartLine[],
  item: Pick<OrderMenuItem, 'id' | 'name' | 'price'>,
  options: { quantity?: number; note?: string } = {},
): CartLine[] {
  const quantity = clampQuantity(options.quantity ?? 1);
  const note = (options.note ?? '').trim().slice(0, 140);
  const key = cartLineKey(item.id, note);
  const existing = lines.find((line) => cartLineKey(line.menuItemId, line.note) === key);

  if (!existing) {
    return [...lines, { menuItemId: item.id, name: item.name, price: item.price, quantity, note }];
  }

  return lines.map((line) =>
    cartLineKey(line.menuItemId, line.note) === key
      ? { ...line, quantity: clampQuantity(line.quantity + quantity) }
      : line,
  );
}

export function setCartQuantity(lines: CartLine[], key: string, quantity: number): CartLine[] {
  if (quantity <= 0) {
    return lines.filter((line) => cartLineKey(line.menuItemId, line.note) !== key);
  }
  return lines.map((line) =>
    cartLineKey(line.menuItemId, line.note) === key
      ? { ...line, quantity: clampQuantity(quantity) }
      : line,
  );
}

export function cartQuantityFor(lines: CartLine[], menuItemId: string): number {
  return lines
    .filter((line) => line.menuItemId === menuItemId)
    .reduce((sum, line) => sum + line.quantity, 0);
}

/**
 * Steps a dish up or down from the menu row. Adding uses a plain line;
 * removing takes one from the most recently added line for that dish, so a
 * dish customised with a kitchen note can still be reduced from the menu.
 */
export function adjustDishQuantity(
  lines: CartLine[],
  item: Pick<OrderMenuItem, 'id' | 'name' | 'price'>,
  delta: number,
): CartLine[] {
  if (delta > 0) return addToCart(lines, item, { quantity: delta });

  const target = [...lines].reverse().find((line) => line.menuItemId === item.id);
  if (!target) return lines;
  return setCartQuantity(
    lines,
    cartLineKey(target.menuItemId, target.note),
    target.quantity + delta,
  );
}

export function clampQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) return 1;
  return Math.min(20, Math.max(1, Math.trunc(quantity)));
}

export function cartTotals(lines: CartLine[]): { itemCount: number; total: number } {
  return lines.reduce(
    (totals, line) => ({
      itemCount: totals.itemCount + line.quantity,
      total: totals.total + line.price * line.quantity,
    }),
    { itemCount: 0, total: 0 },
  );
}

/**
 * Client-side guard before submitting. The database re-validates every line,
 * so this exists to give a clear message without a round trip.
 */
export function validateCart(lines: CartLine[], sections: OrderMenuSection[]): string | null {
  if (lines.length === 0) return 'Add at least one dish to your order';

  const available = new Map<string, OrderMenuItem>();
  for (const section of sections) {
    for (const item of section.items) available.set(item.id, item);
  }

  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 20) {
      return `Choose between 1 and 20 of ${line.name}`;
    }
    const item = available.get(line.menuItemId);
    if (!item) return 'A dish in your order is no longer on this menu';
    if (!item.available) return `${item.name} is unavailable right now`;
  }

  return null;
}

/** Payload shape accepted by public.place_food_order. */
export function toOrderPayload(lines: CartLine[]): {
  menu_item_id: string;
  quantity: number;
  note: string | null;
}[] {
  return lines.map((line) => ({
    menu_item_id: line.menuItemId,
    quantity: clampQuantity(line.quantity),
    note: line.note.trim() || null,
  }));
}

export function newOrderToken(): string {
  const cryptoRef = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoRef?.randomUUID) return cryptoRef.randomUUID();
  // RFC 4122 shape; only used for idempotency, never for security.
  const hex = () => Math.floor(Math.random() * 16).toString(16);
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    if (char === 'x') return hex();
    return ((Math.floor(Math.random() * 4) + 8) & 0xf).toString(16);
  });
}

export function orderLinesSummary(lines: FoodOrderLine[]): string {
  return lines.map((line) => `${line.quantity}× ${line.name}`).join(' · ');
}
