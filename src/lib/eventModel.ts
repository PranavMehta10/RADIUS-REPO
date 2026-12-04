/**
 * Events and ticketing: pure types, labels and booking rules.
 *
 * Nothing here talks to Supabase. The backend is the source of truth for
 * inventory, prices, payment state and admission; this module only decides what
 * the UI may offer and how it words it, so it runs under `node --test`.
 */

export type EventKind =
  | 'dining'
  | 'live_music'
  | 'workshop'
  | 'tasting'
  | 'party'
  | 'screening'
  | 'other';

export type EventStatus = 'draft' | 'published' | 'cancelled' | 'completed' | 'archived';

export type TicketOrderStatus = 'pending' | 'paid' | 'cancelled' | 'refunded' | 'failed';

export type TicketStatus = 'valid' | 'used' | 'cancelled' | 'refunded';

export type ScanOutcome = 'accepted' | 'duplicate' | 'invalid' | 'cancelled' | 'unpaid';

export interface EventSummary {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  eventType: EventKind;
  status: EventStatus;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  ageLimit: number | null;
  coverPath: string | null;
  coverUrl: string | null;
  venueId: string;
  venueName: string;
  city: string | null;
  fromPrice: number;
  currency: string;
  ticketsRemaining: number;
}

export interface TicketTypeOption {
  id: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  quantityTotal: number;
  quantitySold: number;
  perOrderLimit: number;
  isActive: boolean;
  salesStartAt: string | null;
  salesEndAt: string | null;
  position: number;
}

export interface EventDetail extends EventSummary {
  organiserName: string;
  address: string | null;
  ticketTypes: TicketTypeOption[];
}

export interface IssuedTicket {
  id: string;
  ticketCode: string;
  status: TicketStatus;
  attendeeName: string | null;
  qrToken: string;
  issuedAt: string | null;
  usedAt: string | null;
}

export interface TicketOrderEventInfo {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  venue: string | null;
}

export interface TicketOrder {
  orderId: string;
  orderCode: string;
  eventId: string;
  ticketTypeId: string;
  ticketTypeName: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  currency: string;
  status: TicketOrderStatus;
  paymentStatus: 'unpaid' | 'authorized' | 'deposit_paid' | 'paid' | 'refund_pending' | 'partially_refunded' | 'refunded' | 'failed';
  paymentReference: string | null;
  checkoutUrl: string | null;
  linkExpiresAt: string | null;
  failureCode: string | null;
  failureReason: string | null;
  paidAt: string | null;
  refundStatus: 'none' | 'requested' | 'processing' | 'refunded' | 'failed';
  gatewayConfigured: boolean;
  event: TicketOrderEventInfo | null;
  tickets: IssuedTicket[];
}

export interface ScanResult {
  result: ScanOutcome;
  ticketCode?: string;
  eventTitle?: string;
  ticketType?: string;
  attendeeName?: string;
  orderCode?: string;
  usedAt?: string;
}

export interface EventTicketStats {
  eventId: string;
  ticketsIssued: number;
  ticketsValid: number;
  ticketsUsed: number;
  ordersPaid: number;
  ordersPending: number;
  revenue: number;
  currency: string;
  recentScans: {
    id: string;
    result: string;
    createdAt: string;
    ticketCode: string | null;
  }[];
}

/** Money is displayed, never computed, on the client. */
export function formatMoney(amount: number, currency = 'INR'): string {
  const value = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: value % 1 === 0 ? 0 : 2,
    }).format(value);
  } catch {
    return `₹${value.toFixed(0)}`;
  }
}

export function formatEventDate(iso: string, timezone = 'Asia/Kolkata'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone,
    }).format(date);
  } catch {
    return date.toLocaleString('en-IN', { day: 'numeric', month: 'short' });
  }
}

export function eventKindLabel(kind: EventKind): string {
  switch (kind) {
    case 'live_music':
      return 'Live music';
    case 'workshop':
      return 'Workshop';
    case 'tasting':
      return 'Tasting';
    case 'party':
      return 'Party';
    case 'screening':
      return 'Screening';
    case 'dining':
      return 'Dining';
    default:
      return 'Event';
  }
}

export function eventStatusLabel(status: EventStatus): string {
  switch (status) {
    case 'published':
      return 'On sale';
    case 'cancelled':
      return 'Cancelled';
    case 'completed':
      return 'Completed';
    case 'archived':
      return 'Archived';
    default:
      return 'Draft';
  }
}

export type EventPhase = 'draft' | 'scheduled' | 'live' | 'ended' | 'cancelled';

/** Where the event sits relative to now. Drives booking availability. */
export function eventPhase(
  event: { status: EventStatus; startsAt: string; endsAt: string | null },
  now: Date = new Date(),
): EventPhase {
  if (event.status === 'draft') return 'draft';
  if (event.status === 'cancelled' || event.status === 'archived') return 'cancelled';

  const start = new Date(event.startsAt).getTime();
  const end = event.endsAt ? new Date(event.endsAt).getTime() : start + 4 * 60 * 60 * 1000;
  const at = now.getTime();

  if (Number.isFinite(start) && at < start) return 'scheduled';
  if (at <= end) return 'live';
  return 'ended';
}

export type SaleState = 'on_sale' | 'inactive' | 'not_started' | 'ended' | 'sold_out';

export function ticketTypeState(tier: TicketTypeOption, now: Date = new Date()): SaleState {
  if (!tier.isActive) return 'inactive';
  const remaining = tier.quantityTotal - tier.quantitySold;
  if (remaining <= 0) return 'sold_out';

  const at = now.getTime();
  if (tier.salesStartAt) {
    const start = new Date(tier.salesStartAt).getTime();
    if (Number.isFinite(start) && at < start) return 'not_started';
  }
  if (tier.salesEndAt) {
    const end = new Date(tier.salesEndAt).getTime();
    if (Number.isFinite(end) && at >= end) return 'ended';
  }
  return 'on_sale';
}

export function remainingTickets(tier: TicketTypeOption): number {
  return Math.max(0, tier.quantityTotal - tier.quantitySold);
}

/** A tier can be picked only when it is on sale and has stock left. */
export function canSelectTier(tier: TicketTypeOption, now: Date = new Date()): boolean {
  return ticketTypeState(tier, now) === 'on_sale';
}

/** Highest quantity a single order may contain, capped by stock and per-order limit. */
export function maxQuantityFor(tier: TicketTypeOption): number {
  return Math.max(0, Math.min(remainingTickets(tier), Math.max(1, tier.perOrderLimit)));
}

export function clampQuantity(quantity: number, tier: TicketTypeOption): number {
  const max = maxQuantityFor(tier);
  if (max <= 0) return 0;
  if (!Number.isFinite(quantity)) return Math.min(1, max);
  return Math.min(Math.max(1, Math.round(quantity)), max);
}

export function isFreeTier(tier: Pick<TicketTypeOption, 'price'>): boolean {
  return Number(tier.price) <= 0;
}

/** Tiers shown first: on sale, cheapest, then original order. */
export function sortTicketTypes(tiers: TicketTypeOption[], now: Date = new Date()): TicketTypeOption[] {
  return [...tiers].sort((a, b) => {
    const aSale = canSelectTier(a, now) ? 0 : 1;
    const bSale = canSelectTier(b, now) ? 0 : 1;
    if (aSale !== bSale) return aSale - bSale;
    if (a.price !== b.price) return a.price - b.price;
    return a.position - b.position;
  });
}

/** Cheapest selectable tier, used for "from ₹x" on discovery cards. */
export function fromPriceOf(tiers: TicketTypeOption[]): number {
  const prices = tiers.filter((tier) => canSelectTier(tier)).map((tier) => Number(tier.price));
  if (prices.length === 0) return 0;
  return Math.min(...prices);
}

export type CheckoutPhase = 'idle' | 'creating' | 'paying' | 'verifying' | 'paid' | 'failed';

export function ticketOrderPhase(order: TicketOrder | null): CheckoutPhase {
  if (!order) return 'idle';
  if (order.paymentStatus === 'paid' || order.status === 'paid') return 'paid';
  if (order.status === 'failed' || order.status === 'cancelled') return 'failed';
  if (!order.checkoutUrl) return 'creating';
  if (order.paymentReference) return 'verifying';
  return 'paying';
}

/**
 * A paid ticket order must always carry at least one issued ticket. This is the
 * invariant that keeps the wallet from showing "paid" with nothing to scan.
 */
export function ticketsIssuedFor(order: TicketOrder): boolean {
  const paid = order.paymentStatus === 'paid';
  return paid && order.tickets.length >= order.quantity;
}

export function scanResultCopy(result: ScanOutcome): { title: string; message: string; good: boolean } {
  switch (result) {
    case 'accepted':
      return { title: 'Valid ticket', message: 'Admitted. This ticket is now marked used.', good: true };
    case 'duplicate':
      return { title: 'Already scanned', message: 'This ticket was already used for entry.', good: false };
    case 'unpaid':
      return { title: 'Payment not verified', message: 'This booking is not paid. Do not admit.', good: false };
    case 'cancelled':
      return { title: 'Ticket cancelled', message: 'This ticket is no longer valid.', good: false };
    default:
      return { title: 'Not a RADIUS ticket', message: 'No ticket matches this code.', good: false };
  }
}

/**
 * The QR carries the opaque per-ticket token only. The backend resolves it and
 * enforces single use, so a screenshot cannot be replayed and a forged value
 * matches nothing.
 */
export function qrValueFor(ticket: IssuedTicket): string {
  return ticket.qrToken;
}

/** Booking reference shown to the customer and the door team. */
export function bookingReference(order: TicketOrder): string {
  return order.orderCode;
}

export function ticketStatusLabel(status: TicketStatus): string {
  switch (status) {
    case 'used':
      return 'Used';
    case 'cancelled':
      return 'Cancelled';
    case 'refunded':
      return 'Refunded';
    default:
      return 'Valid';
  }
}
