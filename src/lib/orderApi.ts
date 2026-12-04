import { getSupabaseClient } from './supabase';
import {
  type FoodOrder,
  type FoodOrderPaymentStatus,
  type FoodOrderRefundStatus,
  type FoodOrderStatus,
  type OrderMenuSection,
  toOrderPayload,
  type CartLine,
} from './orderModel';

/**
 * Dine-in order data access. Reads use RLS (own order, or the venue's members);
 * every write is a SECURITY DEFINER RPC that re-prices the menu and validates
 * the status transition.
 */

const ORDER_SELECT = `
  id, reference, business_id, status, note, item_count, total_amount, currency,
  cancellation_reason, created_at, accepted_at, ready_at, completed_at, cancelled_at,
  payment_status, payment_method, payment_reference, paid_at, refund_status, refunded_amount,
  food_order_items ( id, name, unit_price, quantity, note ),
  businesses ( name )
`;

interface RawOrderRow {
  id: string;
  reference: string;
  business_id: string;
  status: FoodOrderStatus;
  note: string | null;
  item_count: number;
  total_amount: number | string;
  currency: string;
  cancellation_reason: string | null;
  payment_status: FoodOrderPaymentStatus;
  payment_method: string | null;
  payment_reference: string | null;
  paid_at: string | null;
  refund_status: FoodOrderRefundStatus;
  refunded_amount: number | string;
  created_at: string;
  accepted_at: string | null;
  ready_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  food_order_items:
    | { id: string; name: string; unit_price: number | string; quantity: number; note: string | null }[]
    | null;
  businesses: { name: string } | { name: string }[] | null;
}

function fail(error: { message: string } | null): never {
  throw new Error(error?.message ?? 'Something went wrong');
}

function businessNameOf(row: RawOrderRow): string {
  const relation = row.businesses;
  if (!relation) return 'This restaurant';
  return Array.isArray(relation) ? relation[0]?.name ?? 'This restaurant' : relation.name;
}

function toFoodOrder(row: RawOrderRow): FoodOrder {
  return {
    id: row.id,
    reference: row.reference,
    businessId: row.business_id,
    businessName: businessNameOf(row),
    status: row.status,
    lines: [...(row.food_order_items ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((line) => ({
        id: line.id,
        name: line.name,
        quantity: line.quantity,
        unitPrice: Number(line.unit_price),
        note: line.note,
      })),
    itemCount: row.item_count,
    total: Number(row.total_amount),
    currency: row.currency,
    note: row.note,
    cancellationReason: row.cancellation_reason,
    paymentStatus: row.payment_status ?? 'unpaid',
    paymentMethod: row.payment_method ?? null,
    paymentReference: row.payment_reference ?? null,
    paidAt: row.paid_at ?? null,
    refundStatus: row.refund_status ?? 'none',
    refundedAmount: Number(row.refunded_amount ?? 0),
    createdAt: row.created_at,
    acceptedAt: row.accepted_at,
    readyAt: row.ready_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
  };
}

interface RawMenuSectionRow {
  id: string;
  title: string;
  description: string | null;
  position: number;
  is_active: boolean;
  menu_items:
    | {
        id: string;
        name: string;
        description: string | null;
        price: number | string;
        is_available: boolean;
        is_signature: boolean;
        position: number;
      }[]
    | null;
}

/** Active sections with their dishes, ordered the way the venue arranged them. */
export async function fetchOrderMenu(businessId: string): Promise<OrderMenuSection[]> {
  const { data, error } = await getSupabaseClient()
    .from('menu_sections')
    .select(
      'id, title, description, position, is_active, menu_items ( id, name, description, price, is_available, is_signature, position )',
    )
    .eq('business_id', businessId)
    .eq('is_active', true)
    .order('position', { ascending: true });
  if (error) fail(error);

  return ((data ?? []) as unknown as RawMenuSectionRow[]).map((section) => ({
    id: section.id,
    title: section.title,
    description: section.description,
    items: [...(section.menu_items ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        price: Number(item.price),
        available: item.is_available,
        signature: item.is_signature,
      })),
  }));
}

export interface PlaceFoodOrderInput {
  businessId: string;
  lines: CartLine[];
  note?: string | null;
  clientToken: string;
}

export interface PlacedFoodOrder {
  id: string;
  reference: string;
  status: FoodOrderStatus;
  itemCount: number;
  total: number;
  currency: string;
  duplicate: boolean;
}

export async function placeFoodOrder(input: PlaceFoodOrderInput): Promise<PlacedFoodOrder> {
  const { data, error } = await getSupabaseClient().rpc('place_food_order', {
    p_business_id: input.businessId,
    p_items: toOrderPayload(input.lines),
    p_note: input.note?.trim() || null,
    p_client_token: input.clientToken,
  });
  if (error) fail(error);
  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    id: String(payload.id),
    reference: String(payload.reference),
    status: (payload.status as FoodOrderStatus) ?? 'placed',
    itemCount: Number(payload.item_count ?? 0),
    total: Number(payload.total_amount ?? 0),
    currency: String(payload.currency ?? 'INR'),
    duplicate: payload.duplicate === true,
  };
}

export async function fetchMyFoodOrders(limit = 50): Promise<FoodOrder[]> {
  const { data, error } = await getSupabaseClient()
    .from('food_orders')
    .select(ORDER_SELECT)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error);
  return ((data ?? []) as unknown as RawOrderRow[]).map(toFoodOrder);
}

export async function fetchFoodOrder(id: string): Promise<FoodOrder | null> {
  const { data, error } = await getSupabaseClient()
    .from('food_orders')
    .select(ORDER_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) fail(error);
  return data ? toFoodOrder(data as unknown as RawOrderRow) : null;
}

export async function fetchVenueFoodOrders(businessId: string, limit = 100): Promise<FoodOrder[]> {
  const { data, error } = await getSupabaseClient()
    .from('food_orders')
    .select(ORDER_SELECT)
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error);
  return ((data ?? []) as unknown as RawOrderRow[]).map(toFoodOrder);
}

export async function advanceFoodOrder(
  id: string,
  status: Exclude<FoodOrderStatus, 'placed'>,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('advance_food_order', {
    p_order_id: id,
    p_status: status,
  });
  if (error) fail(error);
}

export async function cancelFoodOrder(id: string, reason?: string | null): Promise<void> {
  const { error } = await getSupabaseClient().rpc('cancel_food_order', {
    p_order_id: id,
    p_reason: reason?.trim() || null,
  });
  if (error) fail(error);
}
