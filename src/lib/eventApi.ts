import { getSupabaseClient } from './supabase';
import {
  eventKindLabel,
  fromPriceOf,
  type EventDetail,
  type EventKind,
  type EventSummary,
  type EventTicketStats,
  type IssuedTicket,
  type ScanResult,
  type TicketOrder,
  type TicketStatus,
  type TicketTypeOption,
} from './eventModel';
import type { PaymentCallbackParams } from './paymentModel';

/**
 * Event and ticketing data access.
 *
 * Reads go through RLS. Every booking, payment and admission decision is a
 * SECURITY DEFINER RPC: the client never sets a price, never mints a ticket and
 * never decides that a QR code is valid.
 */

const EVENT_SELECT = `
  id, slug, title, description, event_type, status, starts_at, ends_at, timezone,
  age_limit, cover_path, business_id,
  businesses ( id, name, address_line1, city ),
  ticket_types ( id, name, description, price, currency, quantity_total, quantity_sold,
    per_order_limit, is_active, sales_start_at, sales_end_at, position )
`;

const TICKET_ORDER_SELECT = `
  id, order_code, event_id, ticket_type_id, quantity, unit_price, total_amount,
  currency, status, payment_status, provider_payment_id, checkout_url, link_expires_at,
  paid_at, refund_status, failure_code, failure_reason, contact_name, contact_email,
  contact_phone, customer_id, created_at,
  ticket_types ( name ),
  events ( id, slug, title, starts_at, ends_at, timezone, businesses ( name ) ),
  tickets ( id, ticket_code, status, attendee_name, qr_token, issued_at, used_at )
`;

interface Row {
  [key: string]: unknown;
}

function fail(error: { message: string } | null): never {
  throw new Error(error?.message ?? 'Something went wrong');
}

async function signCovers(paths: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = [
    ...new Set(paths.filter((path): path is string => typeof path === 'string' && path.length > 0)),
  ];
  if (unique.length === 0) return {};
  const { data, error } = await getSupabaseClient()
    .storage.from('business-media')
    .createSignedUrls(unique, 60 * 60);
  if (error) return {};
  const map: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) map[item.path] = item.signedUrl;
  }
  return map;
}

function toTicketTypes(raw: unknown): TicketTypeOption[] {
  const rows = Array.isArray(raw) ? (raw as Row[]) : [];
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name ?? 'Ticket'),
    description: (row.description as string | null) ?? null,
    price: Number(row.price ?? 0),
    currency: String(row.currency ?? 'INR'),
    quantityTotal: Number(row.quantity_total ?? 0),
    quantitySold: Number(row.quantity_sold ?? 0),
    perOrderLimit: Number(row.per_order_limit ?? 6),
    isActive: row.is_active === true,
    salesStartAt: (row.sales_start_at as string | null) ?? null,
    salesEndAt: (row.sales_end_at as string | null) ?? null,
    position: Number(row.position ?? 0),
  }));
}

function toEvent(row: Row, urls: Record<string, string>): EventSummary {
  const business = (row.businesses ?? {}) as Row;
  const tiers = toTicketTypes(row.ticket_types);
  const coverPath = (row.cover_path as string | null) ?? null;
  return {
    id: String(row.id),
    slug: String(row.slug ?? ''),
    title: String(row.title ?? ''),
    description: (row.description as string | null) ?? null,
    eventType: (row.event_type as EventKind) ?? 'other',
    status: (row.status as EventSummary['status']) ?? 'draft',
    startsAt: String(row.starts_at ?? ''),
    endsAt: (row.ends_at as string | null) ?? null,
    timezone: String(row.timezone ?? 'Asia/Kolkata'),
    ageLimit: row.age_limit === null || row.age_limit === undefined ? null : Number(row.age_limit),
    coverPath,
    coverUrl: coverPath ? urls[coverPath] ?? null : null,
    venueId: String(row.business_id ?? business.id ?? ''),
    venueName: String(business.name ?? 'Venue'),
    city: (business.city as string | null) ?? null,
    fromPrice: fromPriceOf(tiers),
    currency: tiers[0]?.currency ?? 'INR',
    ticketsRemaining: tiers.reduce(
      (total, tier) => total + Math.max(0, tier.quantityTotal - tier.quantitySold),
      0,
    ),
  };
}

function toEventDetail(row: Row, urls: Record<string, string>): EventDetail {
  const business = (row.businesses ?? {}) as Row;
  const summary = toEvent(row, urls);
  const address = [business.address_line1, business.city].filter(Boolean).join(', ');
  return {
    ...summary,
    organiserName: String(business.name ?? 'Organiser'),
    address: address || null,
    ticketTypes: toTicketTypes(row.ticket_types),
  };
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------
export async function listUpcomingEvents(): Promise<EventSummary[]> {
  const { data, error } = await getSupabaseClient()
    .from('events')
    .select(EVENT_SELECT)
    .eq('status', 'published')
    .gte('starts_at', new Date().toISOString())
    .order('starts_at', { ascending: true })
    .limit(60);
  if (error) fail(error);
  const rows = (data ?? []) as unknown as Row[];
  const urls = await signCovers(rows.map((row) => row.cover_path as string | null));
  return rows.map((row) => toEvent(row, urls));
}

export async function fetchEventDetail(id: string): Promise<EventDetail | null> {
  const { data, error } = await getSupabaseClient()
    .from('events')
    .select(EVENT_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) fail(error);
  if (!data) return null;
  const row = data as unknown as Row;
  const urls = await signCovers([row.cover_path as string | null]);
  return toEventDetail(row, urls);
}

// ---------------------------------------------------------------------------
// Booking
// ---------------------------------------------------------------------------
interface RawTicketOrder {
  order_id: string;
  order_code: string;
  event_id: string;
  ticket_type_id: string;
  quantity: number;
  unit_price: number | string;
  total_amount: number | string;
  currency: string;
  status: TicketOrder['status'];
  payment_status: TicketOrder['paymentStatus'];
  payment_reference: string | null;
  checkout_url: string | null;
  link_expires_at: string | null;
  failure_code: string | null;
  failure_reason: string | null;
  paid_at: string | null;
  refund_status: TicketOrder['refundStatus'];
  gateway_configured: boolean;
  ticket_type?: { name?: string } | null;
  event?: Row | null;
  tickets?: Row[];
}

function toIssuedTicket(row: Row): IssuedTicket {
  return {
    id: String(row.id),
    ticketCode: String(row.ticket_code ?? ''),
    status: (row.status as TicketStatus) ?? 'valid',
    attendeeName: (row.attendee_name as string | null) ?? null,
    qrToken: String(row.qr_token ?? ''),
    issuedAt: (row.issued_at as string | null) ?? null,
    usedAt: (row.used_at as string | null) ?? null,
  };
}

function toTicketOrder(raw: unknown): TicketOrder {
  const payload = (raw ?? {}) as RawTicketOrder;
  const event = (payload.event ?? null) as Row | null;
  const business = event ? ((event.businesses ?? {}) as Row) : null;
  return {
    orderId: String(payload.order_id ?? ''),
    orderCode: String(payload.order_code ?? ''),
    eventId: String(payload.event_id ?? ''),
    ticketTypeId: String(payload.ticket_type_id ?? ''),
    ticketTypeName: String(payload.ticket_type?.name ?? 'Ticket'),
    quantity: Number(payload.quantity ?? 0),
    unitPrice: Number(payload.unit_price ?? 0),
    totalAmount: Number(payload.total_amount ?? 0),
    currency: String(payload.currency ?? 'INR'),
    status: payload.status ?? 'pending',
    paymentStatus: payload.payment_status ?? 'unpaid',
    paymentReference: payload.payment_reference ?? null,
    checkoutUrl: payload.checkout_url ?? null,
    linkExpiresAt: payload.link_expires_at ?? null,
    failureCode: payload.failure_code ?? null,
    failureReason: payload.failure_reason ?? null,
    paidAt: payload.paid_at ?? null,
    refundStatus: payload.refund_status ?? 'none',
    gatewayConfigured: payload.gateway_configured === true,
    event: event
      ? {
          id: String(event.id ?? ''),
          slug: String(event.slug ?? ''),
          title: String(event.title ?? ''),
          startsAt: String(event.starts_at ?? ''),
          endsAt: (event.ends_at as string | null) ?? null,
          timezone: String(event.timezone ?? 'Asia/Kolkata'),
          venue: (business?.name as string | null) ?? null,
        }
      : null,
    tickets: (payload.tickets ?? []).map(toIssuedTicket),
  };
}

export interface BeginTicketOrderInput {
  eventId: string;
  ticketTypeId: string;
  quantity: number;
  clientToken: string;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
}

export async function beginTicketOrder(input: BeginTicketOrderInput): Promise<TicketOrder> {
  const { data, error } = await getSupabaseClient().rpc('begin_ticket_order', {
    p_event_id: input.eventId,
    p_ticket_type_id: input.ticketTypeId,
    p_quantity: input.quantity,
    p_client_token: input.clientToken,
    p_contact_name: input.contactName?.trim() || null,
    p_contact_email: input.contactEmail?.trim() || null,
    p_contact_phone: input.contactPhone?.trim() || null,
  });
  if (error) fail(error);
  return toTicketOrder(data);
}

export async function refreshTicketOrder(orderId: string): Promise<TicketOrder> {
  const { data, error } = await getSupabaseClient().rpc('refresh_ticket_order', {
    p_order_id: orderId,
  });
  if (error) fail(error);
  return toTicketOrder(data);
}

export async function confirmTicketOrder(
  orderId: string,
  params: PaymentCallbackParams,
): Promise<TicketOrder> {
  const { data, error } = await getSupabaseClient().rpc('confirm_ticket_order', {
    p_order_id: orderId,
    p_provider_payment_id: params.paymentId,
    p_signature: params.signature,
    p_link_id: params.linkId,
    p_link_reference: params.linkReference,
    p_link_status: params.linkStatus,
  });
  if (error) fail(error);
  return toTicketOrder(data);
}

export async function cancelTicketOrder(orderId: string): Promise<TicketOrder> {
  const { data, error } = await getSupabaseClient().rpc('cancel_ticket_order', {
    p_order_id: orderId,
  });
  if (error) fail(error);
  return toTicketOrder(data);
}

/** Waits for the hosted checkout link Postgres creates asynchronously. */
export async function waitForTicketCheckout(
  orderId: string,
  attempts = 6,
  delayMs = 900,
): Promise<TicketOrder> {
  let order = await refreshTicketOrder(orderId);
  for (let index = 0; index < attempts; index += 1) {
    if (order.checkoutUrl) return order;
    if (order.status === 'failed' || order.status === 'cancelled') return order;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    order = await refreshTicketOrder(orderId);
  }
  return order;
}

/** Polls the order until tickets are issued or the checkout fails. */
export async function waitForTickets(orderId: string, attempts = 6, delayMs = 1500): Promise<TicketOrder> {
  let order = await refreshTicketOrder(orderId);
  for (let index = 0; index < attempts; index += 1) {
    if (order.paymentStatus === 'paid') return order;
    if (order.status === 'failed' || order.status === 'cancelled') return order;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    order = await refreshTicketOrder(orderId);
  }
  return order;
}

// ---------------------------------------------------------------------------
// Wallet
// ---------------------------------------------------------------------------
function toOrderRow(row: Row): TicketOrder {
  const tickets = Array.isArray(row.tickets) ? (row.tickets as Row[]) : [];
  const event = (row.events ?? null) as Row | null;
  const business = event ? ((event.businesses ?? {}) as Row) : null;
  const tier = (row.ticket_types ?? {}) as Row;
  return {
    orderId: String(row.id),
    orderCode: String(row.order_code ?? ''),
    eventId: String(row.event_id ?? ''),
    ticketTypeId: String(row.ticket_type_id ?? ''),
    ticketTypeName: String(tier.name ?? 'Ticket'),
    quantity: Number(row.quantity ?? 0),
    unitPrice: Number(row.unit_price ?? 0),
    totalAmount: Number(row.total_amount ?? 0),
    currency: String(row.currency ?? 'INR'),
    status: (row.status as TicketOrder['status']) ?? 'pending',
    paymentStatus: (row.payment_status as TicketOrder['paymentStatus']) ?? 'unpaid',
    paymentReference: (row.provider_payment_id as string | null) ?? null,
    checkoutUrl: (row.checkout_url as string | null) ?? null,
    linkExpiresAt: (row.link_expires_at as string | null) ?? null,
    failureCode: (row.failure_code as string | null) ?? null,
    failureReason: (row.failure_reason as string | null) ?? null,
    paidAt: (row.paid_at as string | null) ?? null,
    refundStatus: (row.refund_status as TicketOrder['refundStatus']) ?? 'none',
    gatewayConfigured: true,
    event: event
      ? {
          id: String(event.id ?? ''),
          slug: String(event.slug ?? ''),
          title: String(event.title ?? ''),
          startsAt: String(event.starts_at ?? ''),
          endsAt: (event.ends_at as string | null) ?? null,
          timezone: String(event.timezone ?? 'Asia/Kolkata'),
          venue: (business?.name as string | null) ?? null,
        }
      : null,
    tickets: tickets.map(toIssuedTicket),
  };
}

export async function fetchMyTicketOrders(): Promise<TicketOrder[]> {
  const { data: userData } = await getSupabaseClient().auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new Error('Please sign in');

  const { data, error } = await getSupabaseClient()
    .from('ticket_orders')
    .select(TICKET_ORDER_SELECT)
    .eq('customer_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) fail(error);
  return ((data ?? []) as unknown as Row[]).map(toOrderRow);
}

export async function fetchTicketOrder(orderId: string): Promise<TicketOrder | null> {
  const { data, error } = await getSupabaseClient()
    .from('ticket_orders')
    .select(TICKET_ORDER_SELECT)
    .eq('id', orderId)
    .maybeSingle();
  if (error) fail(error);
  return data ? toOrderRow(data as unknown as Row) : null;
}

// ---------------------------------------------------------------------------
// Admission
// ---------------------------------------------------------------------------
export async function validateTicket(code: string): Promise<ScanResult> {
  const { data, error } = await getSupabaseClient().rpc('validate_ticket', { p_code: code });
  if (error) fail(error);
  const payload = (data ?? {}) as Row;
  return {
    result: (payload.result as ScanResult['result']) ?? 'invalid',
    ticketCode: (payload.ticket_code as string | undefined) ?? undefined,
    eventTitle: (payload.event_title as string | undefined) ?? undefined,
    ticketType: (payload.ticket_type as string | undefined) ?? undefined,
    attendeeName: (payload.attendee_name as string | undefined) ?? undefined,
    orderCode: (payload.order_code as string | undefined) ?? undefined,
    usedAt: (payload.used_at as string | undefined) ?? undefined,
  };
}

export async function fetchEventTicketStats(eventId: string): Promise<EventTicketStats> {
  const { data, error } = await getSupabaseClient().rpc('event_ticket_stats', {
    p_event_id: eventId,
  });
  if (error) fail(error);
  const payload = (data ?? {}) as Row;
  return {
    eventId: String(payload.event_id ?? eventId),
    ticketsIssued: Number(payload.tickets_issued ?? 0),
    ticketsValid: Number(payload.tickets_valid ?? 0),
    ticketsUsed: Number(payload.tickets_used ?? 0),
    ordersPaid: Number(payload.orders_paid ?? 0),
    ordersPending: Number(payload.orders_pending ?? 0),
    revenue: Number(payload.revenue ?? 0),
    currency: String(payload.currency ?? 'INR'),
    recentScans: (Array.isArray(payload.recent_scans) ? payload.recent_scans : []).map(
      (scan: Row) => ({
        id: String(scan.id),
        result: String(scan.result ?? ''),
        createdAt: String(scan.created_at ?? ''),
        ticketCode: (scan.ticket_code as string | null) ?? null,
      }),
    ),
  };
}

// ---------------------------------------------------------------------------
// Organiser
// ---------------------------------------------------------------------------
export interface EventDraft {
  title: string;
  description?: string | null;
  eventType: EventKind;
  startsAt: string;
  endsAt?: string | null;
  status: 'draft' | 'published';
  ageLimit?: number | null;
}

function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || 'event'}-${suffix}`;
}

export async function listManagedEvents(businessId: string): Promise<EventSummary[]> {
  const { data, error } = await getSupabaseClient()
    .from('events')
    .select(EVENT_SELECT)
    .eq('business_id', businessId)
    .order('starts_at', { ascending: false })
    .limit(80);
  if (error) fail(error);
  const rows = (data ?? []) as unknown as Row[];
  const urls = await signCovers(rows.map((row) => row.cover_path as string | null));
  return rows.map((row) => toEvent(row, urls));
}

export async function createEvent(businessId: string, draft: EventDraft): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('events')
    .insert({
      business_id: businessId,
      title: draft.title.trim(),
      slug: slugify(draft.title),
      description: draft.description?.trim() || null,
      event_type: draft.eventType,
      status: draft.status,
      starts_at: draft.startsAt,
      ends_at: draft.endsAt ?? null,
      age_limit: draft.ageLimit ?? null,
    })
    .select('id')
    .single();
  if (error) fail(error);
  return String((data as Row).id);
}

export async function updateEvent(
  eventId: string,
  patch: Partial<{
    title: string;
    description: string | null;
    event_type: EventKind;
    starts_at: string;
    ends_at: string | null;
    status: EventSummary['status'];
    cover_path: string | null;
    age_limit: number | null;
  }>,
): Promise<void> {
  const { data, error } = await getSupabaseClient()
    .from('events')
    .update(patch)
    .eq('id', eventId)
    .select('id');
  if (error) fail(error);
  if (!data || data.length === 0) throw new Error('You cannot edit this event');
}

export async function uploadEventCover(businessId: string, uri: string): Promise<string> {
  const response = await fetch(uri);
  const mime = response.headers.get('content-type') ?? 'image/jpeg';
  const buffer = await response.arrayBuffer();
  const extension = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
  const path = `${businessId}/event-${Date.now()}.${extension}`;
  const { error } = await getSupabaseClient()
    .storage.from('business-media')
    .upload(path, buffer, { contentType: mime, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

export interface TicketTypeDraft {
  name: string;
  description?: string | null;
  price: number;
  quantityTotal: number;
  perOrderLimit: number;
  isActive?: boolean;
  salesStartAt?: string | null;
  salesEndAt?: string | null;
}

export async function createTicketType(eventId: string, draft: TicketTypeDraft): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('ticket_types')
    .insert({
      event_id: eventId,
      name: draft.name.trim(),
      description: draft.description?.trim() || null,
      price: draft.price,
      quantity_total: draft.quantityTotal,
      per_order_limit: draft.perOrderLimit,
      is_active: draft.isActive ?? true,
      sales_start_at: draft.salesStartAt ?? null,
      sales_end_at: draft.salesEndAt ?? null,
    })
    .select('id')
    .single();
  if (error) fail(error);
  return String((data as Row).id);
}

export async function updateTicketType(
  ticketTypeId: string,
  patch: Partial<{
    name: string;
    description: string | null;
    price: number;
    quantity_total: number;
    per_order_limit: number;
    is_active: boolean;
    sales_start_at: string | null;
    sales_end_at: string | null;
  }>,
): Promise<void> {
  const { data, error } = await getSupabaseClient()
    .from('ticket_types')
    .update(patch)
    .eq('id', ticketTypeId)
    .select('id');
  if (error) fail(error);
  if (!data || data.length === 0) throw new Error('You cannot edit this ticket type');
}

export async function deleteTicketType(ticketTypeId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('ticket_types')
    .delete()
    .eq('id', ticketTypeId);
  if (error) fail(error);
}

export interface EventOrderRow {
  orderId: string;
  orderCode: string;
  quantity: number;
  totalAmount: number;
  currency: string;
  status: string;
  paymentStatus: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  createdAt: string;
  ticketCodes: string[];
  usedCount: number;
}

export async function listEventOrders(eventId: string): Promise<EventOrderRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('ticket_orders')
    .select(
      'id, order_code, quantity, total_amount, currency, status, payment_status, contact_name, contact_email, contact_phone, created_at, tickets ( ticket_code, status )',
    )
    .eq('event_id', eventId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) fail(error);
  return ((data ?? []) as unknown as Row[]).map((row) => {
    const tickets = Array.isArray(row.tickets) ? (row.tickets as Row[]) : [];
    return {
      orderId: String(row.id),
      orderCode: String(row.order_code ?? ''),
      quantity: Number(row.quantity ?? 0),
      totalAmount: Number(row.total_amount ?? 0),
      currency: String(row.currency ?? 'INR'),
      status: String(row.status ?? ''),
      paymentStatus: String(row.payment_status ?? ''),
      contactName: (row.contact_name as string | null) ?? null,
      contactEmail: (row.contact_email as string | null) ?? null,
      contactPhone: (row.contact_phone as string | null) ?? null,
      createdAt: String(row.created_at ?? ''),
      ticketCodes: tickets.map((ticket) => String(ticket.ticket_code ?? '')),
      usedCount: tickets.filter((ticket) => ticket.status === 'used').length,
    };
  });
}

export { eventKindLabel };
