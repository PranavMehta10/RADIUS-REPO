/**
 * Pure reservation model: view types, status copy, cancellation rules and
 * row→view mapping. No Supabase or React Native imports, so it is unit-testable
 * in Node.
 */

export type ReservationStatus =
  | 'pending'
  | 'confirmed'
  | 'seated'
  | 'completed'
  | 'cancelled'
  | 'declined'
  | 'no_show';

export type ReservationTone = 'accent' | 'amber' | 'muted' | 'danger';

export interface ReservationSlot {
  time: string;
  label: string;
  remaining: number;
  available: boolean;
}

export interface ReservationAvailability {
  available: boolean;
  reason: string | null;
  slots: ReservationSlot[];
  autoConfirm: boolean;
  durationMinutes: number;
  maxPartySize: number;
  leadTimeMinutes: number;
  maxDaysAhead: number;
  cancellationCutoffMinutes: number;
  cancellationPolicy: string | null;
  opensAt: string | null;
  closesAt: string | null;
}

export interface Reservation {
  id: string;
  reference: string;
  businessId: string;
  businessName: string;
  businessCoverPath: string | null;
  status: ReservationStatus;
  partySize: number;
  date: string;
  time: string;
  durationMinutes: number;
  occasion: string | null;
  specialRequests: string | null;
  contactName: string;
  contactPhone: string;
  reviewNote: string | null;
  cancellationReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
}

export interface ReservationHistoryEntry {
  id: string;
  fromStatus: ReservationStatus | null;
  toStatus: ReservationStatus;
  note: string | null;
  at: string;
}

export interface ReservationSettings {
  businessId: string;
  autoConfirm: boolean;
  slotIntervalMinutes: number;
  durationMinutes: number;
  slotCapacity: number;
  maxPartySize: number;
  leadTimeMinutes: number;
  maxDaysAhead: number;
  cancellationCutoffMinutes: number;
  cancellationPolicy: string | null;
}

const STATUS_COPY: Record<ReservationStatus, string> = {
  pending: 'AWAITING CONFIRMATION',
  confirmed: 'CONFIRMED',
  seated: 'SEATED',
  completed: 'COMPLETED',
  cancelled: 'CANCELLED',
  declined: 'NOT ACCEPTED',
  no_show: 'NO SHOW',
};

export function statusLabel(status: ReservationStatus): string {
  return STATUS_COPY[status] ?? status.toUpperCase();
}

export function statusTone(status: ReservationStatus): ReservationTone {
  switch (status) {
    case 'confirmed':
    case 'seated':
      return 'accent';
    case 'pending':
      return 'amber';
    case 'declined':
    case 'cancelled':
      return 'danger';
    default:
      return 'muted';
  }
}

const AVAILABILITY_COPY: Record<string, string> = {
  not_found: 'This restaurant could not be found.',
  not_public: 'This restaurant is not taking reservations right now.',
  not_accepting: 'This restaurant is not accepting reservations right now.',
  hours_unavailable: 'This restaurant has not published its opening hours yet.',
  date_in_past: 'Choose a date from today onwards.',
  too_far_ahead: 'That date is too far ahead.',
  party_too_large: 'That party is larger than this restaurant accepts online.',
};

export function availabilityMessage(reason: string | null): string | null {
  if (!reason) return null;
  return AVAILABILITY_COPY[reason] ?? 'Reservations are not available for this date.';
}

export function formatSlotLabel(time: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!match) return time;
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const display = hours % 12 === 0 ? 12 : hours % 12;
  return `${display}:${minutes} ${suffix}`;
}

/** Local ISO date (YYYY-MM-DD) without UTC drift. */
export function localIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface ReservationDay {
  iso: string;
  weekday: string;
  day: string;
  month: string;
}

export function nextReservationDays(count = 14, from: Date = new Date()): ReservationDay[] {
  const days: ReservationDay[] = [];
  for (let index = 0; index < count; index += 1) {
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + index);
    days.push({
      iso: localIsoDate(date),
      weekday: date.toLocaleDateString('en-IN', { weekday: 'short' }),
      day: `${date.getDate()}`,
      month: date.toLocaleDateString('en-IN', { month: 'short' }),
    });
  }
  return days;
}

/** Minutes from now until the reservation starts (negative once it has started). */
export function minutesUntilReservation(
  reservation: Pick<Reservation, 'date' | 'time'>,
  now: Date = new Date(),
): number {
  const [hours, minutes] = reservation.time.split(':').map(Number);
  const [year, month, day] = reservation.date.split('-').map(Number);
  const start = new Date(year, (month ?? 1) - 1, day ?? 1, hours ?? 0, minutes ?? 0, 0, 0);
  return Math.round((start.getTime() - now.getTime()) / 60000);
}

/**
 * Customers may cancel a pending request at any time before it starts, and a
 * confirmed table until the venue's cutoff. Restaurants are never limited.
 */
export function canCustomerCancel(
  reservation: Pick<Reservation, 'status' | 'date' | 'time'>,
  cutoffMinutes: number,
  now: Date = new Date(),
): boolean {
  if (reservation.status !== 'pending' && reservation.status !== 'confirmed') return false;
  const minutes = minutesUntilReservation(reservation, now);
  if (minutes <= 0) return false;
  if (reservation.status === 'pending') return true;
  return minutes >= cutoffMinutes;
}

export function cancellationRuleCopy(cutoffMinutes: number): string {
  if (cutoffMinutes <= 0) return 'You can cancel this table up to the start time.';
  const hours = cutoffMinutes / 60;
  const window = Number.isInteger(hours) ? `${hours} hour${hours === 1 ? '' : 's'}` : `${cutoffMinutes} minutes`;
  return `Cancel at least ${window} before your table.`;
}

export function isUpcomingReservation(
  reservation: Pick<Reservation, 'status' | 'date' | 'time'>,
  now: Date = new Date(),
): boolean {
  if (reservation.status !== 'pending' && reservation.status !== 'confirmed' && reservation.status !== 'seated') {
    return false;
  }
  return minutesUntilReservation(reservation, now) > -180;
}

export function newClientToken(): string {
  const cryptoRef = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoRef?.randomUUID) return cryptoRef.randomUUID();
  // RFC 4122 shape; only used for idempotency, never for security.
  const hex = () => Math.floor(Math.random() * 16).toString(16);
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    if (char === 'x') return hex();
    return ((Math.floor(Math.random() * 4) + 8) & 0xf).toString(16);
  });
}

export interface RawReservationRow {
  id: string;
  reference: string;
  business_id: string;
  status: string;
  party_size: number;
  booking_date: string;
  booking_time: string;
  duration_minutes: number;
  occasion: string | null;
  special_requests: string | null;
  contact_name: string;
  contact_phone: string;
  review_reason?: string | null;
  decision_note?: string | null;
  cancellation_reason: string | null;
  created_at: string;
  confirmed_at: string | null;
  cancelled_at: string | null;
  businesses?: { name: string | null; cover_path: string | null } | null;
}

function normaliseTime(value: string): string {
  return value.length >= 5 ? value.slice(0, 5) : value;
}

function normaliseStatus(value: string): ReservationStatus {
  const known: ReservationStatus[] = [
    'pending',
    'confirmed',
    'seated',
    'completed',
    'cancelled',
    'declined',
    'no_show',
  ];
  return (known as string[]).includes(value) ? (value as ReservationStatus) : 'pending';
}

export function toReservation(row: RawReservationRow): Reservation {
  return {
    id: row.id,
    reference: row.reference,
    businessId: row.business_id,
    businessName: row.businesses?.name ?? 'Restaurant',
    businessCoverPath: row.businesses?.cover_path ?? null,
    status: normaliseStatus(row.status),
    partySize: row.party_size,
    date: row.booking_date,
    time: normaliseTime(row.booking_time),
    durationMinutes: row.duration_minutes,
    occasion: row.occasion,
    specialRequests: row.special_requests,
    contactName: row.contact_name,
    contactPhone: row.contact_phone,
    reviewNote: row.decision_note ?? null,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    cancelledAt: row.cancelled_at,
  };
}

export interface AvailabilityPayload {
  available?: boolean;
  reason?: string | null;
  slots?: ReservationSlot[];
  auto_confirm?: boolean;
  duration_minutes?: number;
  max_party_size?: number;
  lead_time_minutes?: number;
  max_days_ahead?: number;
  cancellation_cutoff_minutes?: number;
  cancellation_policy?: string | null;
  opens_at?: string | null;
  closes_at?: string | null;
}

export function toAvailability(payload: AvailabilityPayload | null): ReservationAvailability {
  return {
    available: payload?.available === true,
    reason: payload?.reason ?? null,
    slots: Array.isArray(payload?.slots) ? payload!.slots : [],
    autoConfirm: payload?.auto_confirm === true,
    durationMinutes: payload?.duration_minutes ?? 90,
    maxPartySize: payload?.max_party_size ?? 8,
    leadTimeMinutes: payload?.lead_time_minutes ?? 60,
    maxDaysAhead: payload?.max_days_ahead ?? 30,
    cancellationCutoffMinutes: payload?.cancellation_cutoff_minutes ?? 120,
    cancellationPolicy: payload?.cancellation_policy ?? null,
    opensAt: payload?.opens_at ?? null,
    closesAt: payload?.closes_at ?? null,
  };
}

export function formatReservationDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, (month ?? 1) - 1, day ?? 1);
  return date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatReservationDateLong(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, (month ?? 1) - 1, day ?? 1);
  return date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
}
