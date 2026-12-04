import { getSupabaseClient } from './supabase';
import {
  toAvailability,
  toReservation,
  type RawReservationRow,
  type Reservation,
  type ReservationAvailability,
  type ReservationHistoryEntry,
  type ReservationSettings,
  type ReservationStatus,
} from './reservationModel';

/**
 * Reservation data access. Every write is a SECURITY DEFINER RPC that validates
 * publication, opening hours, capacity, ownership and status transitions; the
 * client never decides availability or permissions.
 */

const RESERVATION_SELECT = `
  id, reference, business_id, status, party_size, booking_date, booking_time,
  duration_minutes, occasion, special_requests, contact_name, contact_phone,
  decision_note, cancellation_reason, created_at, confirmed_at, cancelled_at,
  businesses ( name, cover_path )
`;

function fail(error: { message: string } | null): never {
  throw new Error(error?.message ?? 'Something went wrong');
}

export async function fetchReservationAvailability(
  businessId: string,
  date: string,
  partySize: number,
): Promise<ReservationAvailability> {
  const { data, error } = await getSupabaseClient().rpc('get_reservation_availability', {
    p_business_id: businessId,
    p_date: date,
    p_party_size: partySize,
  });
  if (error) fail(error);
  return toAvailability(data as Record<string, unknown> | null);
}

export interface CreateReservationInput {
  businessId: string;
  date: string;
  time: string;
  partySize: number;
  contactName: string;
  contactPhone: string;
  specialRequests?: string | null;
  occasion?: string | null;
  clientToken: string;
}

export interface CreatedReservation {
  id: string;
  reference: string;
  status: ReservationStatus;
  autoConfirmed: boolean;
  duplicate: boolean;
}

export async function createReservation(input: CreateReservationInput): Promise<CreatedReservation> {
  const { data, error } = await getSupabaseClient().rpc('create_reservation', {
    p_business_id: input.businessId,
    p_booking_date: input.date,
    p_booking_time: input.time,
    p_party_size: input.partySize,
    p_contact_name: input.contactName,
    p_contact_phone: input.contactPhone,
    p_special_requests: input.specialRequests?.trim() || null,
    p_occasion: input.occasion?.trim() || null,
    p_client_token: input.clientToken,
  });
  if (error) fail(error);
  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    id: String(payload.id),
    reference: String(payload.reference),
    status: (payload.status as ReservationStatus) ?? 'pending',
    autoConfirmed: payload.auto_confirmed === true,
    duplicate: payload.duplicate === true,
  };
}

export async function fetchMyReservations(): Promise<Reservation[]> {
  const { data, error } = await getSupabaseClient()
    .from('bookings')
    .select(RESERVATION_SELECT)
    .order('booking_date', { ascending: false })
    .order('booking_time', { ascending: false })
    .limit(100);
  if (error) fail(error);
  return ((data ?? []) as unknown as RawReservationRow[]).map(toReservation);
}

export async function fetchReservationById(id: string): Promise<Reservation | null> {
  const { data, error } = await getSupabaseClient()
    .from('bookings')
    .select(RESERVATION_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) fail(error);
  return data ? toReservation(data as unknown as RawReservationRow) : null;
}

export async function fetchBusinessReservations(businessId: string): Promise<Reservation[]> {
  const { data, error } = await getSupabaseClient()
    .from('bookings')
    .select(RESERVATION_SELECT)
    .eq('business_id', businessId)
    .order('booking_date', { ascending: true })
    .order('booking_time', { ascending: true })
    .limit(200);
  if (error) fail(error);
  return ((data ?? []) as unknown as RawReservationRow[]).map(toReservation);
}

export async function fetchReservationHistory(bookingId: string): Promise<ReservationHistoryEntry[]> {
  const { data, error } = await getSupabaseClient()
    .from('booking_status_history')
    .select('id, from_status, to_status, note, created_at')
    .eq('booking_id', bookingId)
    .order('created_at', { ascending: true });
  if (error) fail(error);
  return ((data ?? []) as {
    id: string;
    from_status: string | null;
    to_status: string;
    note: string | null;
    created_at: string;
  }[]).map((row) => ({
    id: row.id,
    fromStatus: (row.from_status as ReservationStatus | null) ?? null,
    toStatus: row.to_status as ReservationStatus,
    note: row.note,
    at: row.created_at,
  }));
}

export async function cancelReservation(id: string, reason?: string | null): Promise<void> {
  const { error } = await getSupabaseClient().rpc('cancel_reservation', {
    p_booking_id: id,
    p_reason: reason?.trim() || null,
  });
  if (error) fail(error);
}

export async function reviewReservation(
  id: string,
  decision: 'confirmed' | 'declined',
  note?: string | null,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('review_reservation', {
    p_booking_id: id,
    p_decision: decision,
    p_note: note?.trim() || null,
  });
  if (error) fail(error);
}

export async function updateReservationStatus(
  id: string,
  status: 'seated' | 'completed' | 'no_show',
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('update_reservation_status', {
    p_booking_id: id,
    p_status: status,
  });
  if (error) fail(error);
}

export async function fetchReservationSettings(businessId: string): Promise<ReservationSettings | null> {
  const { data, error } = await getSupabaseClient()
    .from('reservation_settings')
    .select(
      'business_id, auto_confirm, slot_interval_minutes, duration_minutes, slot_capacity, max_party_size, lead_time_minutes, max_days_ahead, cancellation_cutoff_minutes, cancellation_policy',
    )
    .eq('business_id', businessId)
    .maybeSingle();
  if (error) fail(error);
  if (!data) return null;
  const row = data as Record<string, unknown>;
  return {
    businessId: String(row.business_id),
    autoConfirm: row.auto_confirm === true,
    slotIntervalMinutes: Number(row.slot_interval_minutes),
    durationMinutes: Number(row.duration_minutes),
    slotCapacity: Number(row.slot_capacity),
    maxPartySize: Number(row.max_party_size),
    leadTimeMinutes: Number(row.lead_time_minutes),
    maxDaysAhead: Number(row.max_days_ahead),
    cancellationCutoffMinutes: Number(row.cancellation_cutoff_minutes),
    cancellationPolicy: (row.cancellation_policy as string | null) ?? null,
  };
}

export interface ReservationSettingsInput {
  autoConfirm: boolean;
  slotIntervalMinutes: number;
  durationMinutes: number;
  slotCapacity: number;
  maxPartySize: number;
  leadTimeMinutes: number;
  maxDaysAhead: number;
  cancellationCutoffMinutes: number;
  cancellationPolicy: string | null;
  bookingAvailable: boolean;
}

export async function saveReservationSettings(
  businessId: string,
  input: ReservationSettingsInput,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_reservation_settings', {
    p_business_id: businessId,
    p_auto_confirm: input.autoConfirm,
    p_slot_interval_minutes: input.slotIntervalMinutes,
    p_duration_minutes: input.durationMinutes,
    p_slot_capacity: input.slotCapacity,
    p_max_party_size: input.maxPartySize,
    p_lead_time_minutes: input.leadTimeMinutes,
    p_max_days_ahead: input.maxDaysAhead,
    p_cancellation_cutoff_minutes: input.cancellationCutoffMinutes,
    p_cancellation_policy: input.cancellationPolicy,
    p_booking_available: input.bookingAvailable,
  });
  if (error) fail(error);
}
