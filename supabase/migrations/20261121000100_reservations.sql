-- ============================================================================
-- RADIUS — 20261121000100: reservations (customer booking + venue operations)
-- ============================================================================
-- Builds on the existing bookings / booking_status_history schema:
--   * one reservation_settings row per business (auto-confirm, duration,
--     interval, capacity, lead time, party size, cancellation cutoff)
--   * a human-readable unique booking reference
--   * server-side availability + capacity validation (advisory-lock serialised)
--   * status transition RPCs for customers and venue owners/managers
--   * notification records in the existing public.notifications inbox
--
-- Every validation lives in a SECURITY DEFINER function. Client roles lose the
-- ability to write bookings directly, so capacity/opening-hours rules cannot be
-- bypassed from the app. RLS still governs reads.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Reservation settings (per business)
-- ---------------------------------------------------------------------------
create table if not exists public.reservation_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  auto_confirm boolean not null default false,
  slot_interval_minutes smallint not null default 30,
  duration_minutes smallint not null default 90,
  slot_capacity smallint not null default 20,
  max_party_size smallint not null default 8,
  lead_time_minutes integer not null default 60,
  max_days_ahead smallint not null default 30,
  cancellation_cutoff_minutes integer not null default 120,
  cancellation_policy text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_settings_interval_range
    check (slot_interval_minutes between 15 and 120),
  constraint reservation_settings_duration_range
    check (duration_minutes between 15 and 480),
  constraint reservation_settings_capacity_range
    check (slot_capacity between 1 and 500),
  constraint reservation_settings_party_range
    check (max_party_size between 1 and 50),
  constraint reservation_settings_lead_range
    check (lead_time_minutes between 0 and 10080),
  constraint reservation_settings_days_range
    check (max_days_ahead between 1 and 180),
  constraint reservation_settings_cutoff_range
    check (cancellation_cutoff_minutes between 0 and 10080),
  constraint reservation_settings_policy_length
    check (cancellation_policy is null or char_length(cancellation_policy) <= 1000)
);

comment on table public.reservation_settings is
  'Per-venue reservation rules. Readable by venue members, written only through set_reservation_settings().';

create trigger reservation_settings_set_updated_at
  before update on public.reservation_settings
  for each row execute function private.set_updated_at();

alter table public.reservation_settings enable row level security;

create policy reservation_settings_select_member
  on public.reservation_settings for select
  to authenticated
  using (private.is_business_member(business_id));

revoke all on public.reservation_settings from public, anon, authenticated;
grant select on public.reservation_settings to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Booking reference + idempotency token
-- ---------------------------------------------------------------------------
alter table public.bookings add column if not exists reference text;
alter table public.bookings add column if not exists client_token uuid;

update public.bookings
   set reference = 'RAD-' || upper(substr(replace(id::text, '-', ''), 1, 8))
 where reference is null;

alter table public.bookings
  alter column reference set default ('RAD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)));
alter table public.bookings alter column reference set not null;

create unique index if not exists bookings_reference_key
  on public.bookings (reference);
create unique index if not exists bookings_client_token_key
  on public.bookings (customer_id, client_token)
  where client_token is not null;

comment on column public.bookings.reference is
  'Customer-facing reservation reference. Unique; generated server-side.';
comment on column public.bookings.client_token is
  'Client-supplied idempotency token so a retried submit cannot create a second reservation.';

-- ---------------------------------------------------------------------------
-- 3. Trusted-write scope for reservation RPCs
-- ---------------------------------------------------------------------------
-- The legacy booking trigger only trusts service_role. Reservation RPCs run as
-- SECURITY DEFINER for ordinary users, so they mint a one-shot scoped token
-- immediately before the single validated write.
create or replace function private.protect_booking_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted boolean :=
    coalesce((select auth.role()), '') = 'service_role'
    or private.is_trusted_write('bookings');
  is_customer boolean;
  is_manager boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.status := 'pending';
      new.payment_status := 'unpaid';
      new.payment_method := null;
      new.payment_reference := null;
      new.paid_at := null;
      new.deposit_amount := 0;
      new.total_amount := 0;
      new.currency := coalesce(
        (select b.currency from public.businesses b where b.id = new.business_id),
        'INR'
      );
      new.refund_status := 'none';
      new.refund_amount := 0;
      new.refunded_at := null;
      new.confirmed_at := null;
      new.cancelled_at := null;
      new.cancellation_reason := null;

      if not (
        private.is_business_public(new.business_id)
        and exists (
          select 1 from public.businesses b
          where b.id = new.business_id and b.booking_available = true
        )
      ) then
        raise exception 'this business is not accepting bookings';
      end if;
    end if;
    return new;
  end if;

  if new.business_id is distinct from old.business_id
     or new.customer_id is distinct from old.customer_id
     or new.created_at is distinct from old.created_at then
    raise exception 'booking business, customer and creation time cannot be changed';
  end if;

  if not trusted and (
    new.payment_status is distinct from old.payment_status
    or new.payment_method is distinct from old.payment_method
    or new.payment_reference is distinct from old.payment_reference
    or new.paid_at is distinct from old.paid_at
    or new.total_amount is distinct from old.total_amount
    or new.deposit_amount is distinct from old.deposit_amount
    or new.currency is distinct from old.currency
    or new.refund_status is distinct from old.refund_status
    or new.refund_amount is distinct from old.refund_amount
    or new.refunded_at is distinct from old.refunded_at
  ) then
    raise exception 'booking payment and refund fields are managed by the payment service';
  end if;

  is_customer := old.customer_id = (select auth.uid());

  if not trusted then
    if is_customer and old.status in ('completed', 'cancelled', 'declined', 'no_show') then
      raise exception 'this booking is closed and can no longer be changed';
    end if;

    if new.status is distinct from old.status then
      if is_customer then
        if not (old.status in ('pending', 'confirmed') and new.status = 'cancelled') then
          raise exception 'customers can only cancel their booking';
        end if;
      else
        is_manager := private.is_business_member(
          old.business_id,
          array['owner', 'manager']::public.membership_role[]
        );
        if not is_manager then
          raise exception 'only the customer or a business manager can change booking status';
        end if;
        if not (
          (old.status = 'pending' and new.status in ('confirmed', 'declined', 'cancelled'))
          or (old.status = 'confirmed' and new.status in ('seated', 'completed', 'cancelled', 'no_show'))
        ) then
          raise exception 'invalid booking status transition from % to %', old.status, new.status;
        end if;
      end if;
    end if;
  end if;

  if new.status = 'cancelled' and new.cancelled_at is null then
    new.cancelled_at := now();
  end if;
  if new.status = 'confirmed' and new.confirmed_at is null then
    new.confirmed_at := now();
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Opening-hours parsing (uses the existing businesses.hours object)
-- ---------------------------------------------------------------------------
create or replace function private.parse_clock_time(p_value text)
returns time
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := upper(btrim(coalesce(p_value, '')));
  m text[];
  h integer;
  mi integer;
  suffix text;
begin
  if v = '' then
    return null;
  end if;
  v := regexp_replace(v, '\s+', ' ', 'g');
  m := regexp_match(v, '^(\d{1,2})(?::(\d{2}))? ?(AM|PM)?$');
  if m is null then
    return null;
  end if;
  h := m[1]::integer;
  mi := coalesce(m[2], '0')::integer;
  suffix := m[3];
  if mi > 59 then
    return null;
  end if;
  if suffix = 'PM' and h < 12 then
    h := h + 12;
  elsif suffix = 'AM' and h = 12 then
    h := 0;
  end if;
  if h > 23 then
    return null;
  end if;
  return make_time(h, mi, 0);
end;
$$;

comment on function private.parse_clock_time(text) is
  'Parses the free-text hours stored in businesses.hours ("12:00 PM", "7:30 PM", "19:00"). Null when unparseable.';

-- Returns minute-of-day bounds for the venue's published hours.
create or replace function private.business_service_hours(
  p_business_id uuid,
  out open_minutes integer,
  out close_minutes integer,
  out reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hours jsonb;
  v_open time;
  v_close time;
begin
  select b.hours into v_hours from public.businesses b where b.id = p_business_id;
  v_open := private.parse_clock_time(v_hours ->> 'open');
  v_close := private.parse_clock_time(v_hours ->> 'close');
  if v_open is null or v_close is null then
    reason := 'hours_unavailable';
    return;
  end if;
  open_minutes := (extract(epoch from v_open) / 60)::integer;
  close_minutes := (extract(epoch from v_close) / 60)::integer;
  if close_minutes <= open_minutes then
    close_minutes := close_minutes + 1440;
  end if;
  reason := null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Availability (public read; no PII)
-- ---------------------------------------------------------------------------
create or replace function public.get_reservation_availability(
  p_business_id uuid,
  p_date date,
  p_party_size integer default 2
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_business record;
  v_interval integer := 30;
  v_duration integer := 90;
  v_capacity integer := 20;
  v_max_party integer := 8;
  v_lead integer := 60;
  v_days integer := 30;
  v_auto boolean := false;
  v_cutoff integer := 120;
  v_policy text;
  v_hours record;
  v_slot integer;
  v_slot_time time;
  v_booked integer;
  v_slots jsonb := '[]'::jsonb;
  v_tz text;
  v_local_now timestamp;
begin
  select b.id, b.name, b.status, b.approval_status, b.booking_available, b.timezone
    into v_business
    from public.businesses b
   where b.id = p_business_id;

  if v_business.id is null then
    return jsonb_build_object('available', false, 'reason', 'not_found', 'slots', v_slots);
  end if;
  if v_business.status <> 'published' or v_business.approval_status <> 'approved' then
    return jsonb_build_object('available', false, 'reason', 'not_public', 'slots', v_slots);
  end if;
  if v_business.booking_available is not true then
    return jsonb_build_object('available', false, 'reason', 'not_accepting', 'slots', v_slots);
  end if;

  select s.slot_interval_minutes, s.duration_minutes, s.slot_capacity,
         s.max_party_size, s.lead_time_minutes, s.max_days_ahead,
         s.auto_confirm, s.cancellation_cutoff_minutes, s.cancellation_policy
    into v_interval, v_duration, v_capacity, v_max_party, v_lead, v_days, v_auto, v_cutoff, v_policy
    from public.reservation_settings s
   where s.business_id = p_business_id;

  v_interval := coalesce(v_interval, 30);
  v_duration := coalesce(v_duration, 90);
  v_capacity := coalesce(v_capacity, 20);
  v_max_party := coalesce(v_max_party, 8);
  v_lead := coalesce(v_lead, 60);
  v_days := coalesce(v_days, 30);
  v_auto := coalesce(v_auto, false);
  v_cutoff := coalesce(v_cutoff, 120);

  v_tz := coalesce(nullif(v_business.timezone, ''), 'Asia/Kolkata');
  v_local_now := now() at time zone v_tz;

  if p_party_size is null or p_party_size < 1 or p_party_size > v_max_party then
    return jsonb_build_object(
      'available', false,
      'reason', 'party_too_large',
      'max_party_size', v_max_party,
      'slots', v_slots
    );
  end if;

  if p_date < v_local_now::date then
    return jsonb_build_object('available', false, 'reason', 'date_in_past', 'slots', v_slots,
      'max_party_size', v_max_party, 'max_days_ahead', v_days);
  end if;
  if p_date > v_local_now::date + v_days then
    return jsonb_build_object('available', false, 'reason', 'too_far_ahead', 'slots', v_slots,
      'max_party_size', v_max_party, 'max_days_ahead', v_days);
  end if;

  v_hours := private.business_service_hours(p_business_id);
  if v_hours.reason is not null then
    return jsonb_build_object('available', false, 'reason', v_hours.reason, 'slots', v_slots,
      'max_party_size', v_max_party, 'max_days_ahead', v_days);
  end if;

  v_slot := v_hours.open_minutes;
  while v_slot + v_duration <= v_hours.close_minutes loop
    if v_slot < 1440 then
      v_slot_time := make_time(v_slot / 60, v_slot % 60, 0);

      if (p_date + v_slot_time) at time zone v_tz >= now() + make_interval(mins => v_lead) then
        select coalesce(sum(b.party_size), 0)
          into v_booked
          from public.bookings b
         where b.business_id = p_business_id
           and b.booking_date = p_date
           and b.status in ('pending', 'confirmed', 'seated')
           and b.booking_time < v_slot_time + make_interval(mins => v_duration)
           and b.booking_time + make_interval(mins => b.duration_minutes) > v_slot_time;

        v_slots := v_slots || jsonb_build_object(
          'time', to_char(v_slot_time, 'HH24:MI'),
          'label', to_char(v_slot_time, 'FMHH12:MI AM'),
          'remaining', greatest(v_capacity - v_booked, 0),
          'available', (v_capacity - v_booked) >= p_party_size
        );
      end if;
    end if;
    v_slot := v_slot + v_interval;
  end loop;

  return jsonb_build_object(
    'available', true,
    'reason', null,
    'timezone', v_tz,
    'auto_confirm', v_auto,
    'duration_minutes', v_duration,
    'slot_interval_minutes', v_interval,
    'slot_capacity', v_capacity,
    'max_party_size', v_max_party,
    'lead_time_minutes', v_lead,
    'max_days_ahead', v_days,
    'cancellation_cutoff_minutes', v_cutoff,
    'cancellation_policy', v_policy,
    'opens_at', lpad((v_hours.open_minutes / 60)::text, 2, '0') || ':' || lpad((v_hours.open_minutes % 60)::text, 2, '0'),
    'closes_at', lpad((least(v_hours.close_minutes, 1440) / 60)::text, 2, '0') || ':' || lpad((least(v_hours.close_minutes, 1440) % 60)::text, 2, '0'),
    'slots', v_slots
  );
end;
$$;

comment on function public.get_reservation_availability(uuid, date, integer) is
  'Public availability for a venue date. Derives slots from businesses.hours and reservation_settings; never invents availability.';

-- ---------------------------------------------------------------------------
-- 6. Create reservation (customer)
-- ---------------------------------------------------------------------------
create or replace function public.create_reservation(
  p_business_id uuid,
  p_booking_date date,
  p_booking_time time,
  p_party_size integer,
  p_contact_name text,
  p_contact_phone text,
  p_special_requests text default null,
  p_occasion text default null,
  p_client_token uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_business record;
  v_interval integer := 30;
  v_duration integer := 90;
  v_capacity integer := 20;
  v_max_party integer := 8;
  v_lead integer := 60;
  v_days integer := 30;
  v_auto boolean := false;
  v_hours record;
  v_slot integer;
  v_booked integer;
  v_existing record;
  v_id uuid;
  v_reference text;
  v_status public.booking_status;
  v_tz text;
  v_local_now timestamp;
  v_name text := btrim(coalesce(p_contact_name, ''));
  v_phone text := btrim(coalesce(p_contact_phone, ''));
  v_notes text := nullif(btrim(coalesce(p_special_requests, '')), '');
  v_occasion text := nullif(btrim(coalesce(p_occasion, '')), '');
begin
  if v_uid is null then
    raise exception 'Please sign in to reserve a table';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'Add the name the table should be held under';
  end if;
  if char_length(v_phone) < 5 or char_length(v_phone) > 20 then
    raise exception 'Add a contact phone number';
  end if;
  if v_notes is not null and char_length(v_notes) > 1000 then
    raise exception 'Special requests must be 1000 characters or fewer';
  end if;
  if v_occasion is not null and char_length(v_occasion) > 80 then
    raise exception 'Occasion is too long';
  end if;

  select b.id, b.name, b.status, b.approval_status, b.booking_available, b.timezone
    into v_business
    from public.businesses b
   where b.id = p_business_id;

  if v_business.id is null then
    raise exception 'This restaurant is not available';
  end if;
  if v_business.status <> 'published' or v_business.approval_status <> 'approved' then
    raise exception 'This restaurant is not taking reservations right now';
  end if;
  if v_business.booking_available is not true then
    raise exception 'This restaurant is not accepting reservations';
  end if;

  select s.slot_interval_minutes, s.duration_minutes, s.slot_capacity,
         s.max_party_size, s.lead_time_minutes, s.max_days_ahead, s.auto_confirm
    into v_interval, v_duration, v_capacity, v_max_party, v_lead, v_days, v_auto
    from public.reservation_settings s
   where s.business_id = p_business_id;

  v_interval := coalesce(v_interval, 30);
  v_duration := coalesce(v_duration, 90);
  v_capacity := coalesce(v_capacity, 20);
  v_max_party := coalesce(v_max_party, 8);
  v_lead := coalesce(v_lead, 60);
  v_days := coalesce(v_days, 30);
  v_auto := coalesce(v_auto, false);

  v_tz := coalesce(nullif(v_business.timezone, ''), 'Asia/Kolkata');
  v_local_now := now() at time zone v_tz;

  if p_party_size is null or p_party_size < 1 or p_party_size > v_max_party then
    raise exception 'This restaurant accepts parties of up to % guests', v_max_party;
  end if;
  if p_booking_date is null or p_booking_time is null then
    raise exception 'Choose a date and time';
  end if;
  if p_booking_date < v_local_now::date then
    raise exception 'That date has already passed';
  end if;
  if p_booking_date > v_local_now::date + v_days then
    raise exception 'Reservations open % days ahead', v_days;
  end if;

  v_hours := private.business_service_hours(p_business_id);
  if v_hours.reason is not null then
    raise exception 'This restaurant has not published its opening hours';
  end if;

  v_slot := (extract(epoch from p_booking_time) / 60)::integer;
  if v_slot < v_hours.open_minutes or v_slot + v_duration > v_hours.close_minutes then
    raise exception 'That time is outside the restaurant''s opening hours';
  end if;
  if (v_slot - v_hours.open_minutes) % v_interval <> 0 then
    raise exception 'Please choose one of the available times';
  end if;
  if (p_booking_date + p_booking_time) at time zone v_tz < now() then
    raise exception 'That time has already passed';
  end if;
  if (p_booking_date + p_booking_time) at time zone v_tz < now() + make_interval(mins => v_lead) then
    raise exception 'This restaurant needs at least % minutes notice', v_lead;
  end if;

  -- Idempotent retry: the same token returns the reservation it already made.
  if p_client_token is not null then
    select b.id, b.reference, b.status, b.booking_date, b.booking_time, b.party_size
      into v_existing
      from public.bookings b
     where b.customer_id = v_uid
       and b.client_token = p_client_token;
    if v_existing.id is not null then
      return jsonb_build_object(
        'id', v_existing.id,
        'reference', v_existing.reference,
        'status', v_existing.status,
        'booking_date', v_existing.booking_date,
        'booking_time', v_existing.booking_time,
        'party_size', v_existing.party_size,
        'duplicate', true
      );
    end if;
  end if;

  -- Serialise concurrent requests for the same venue and date.
  perform pg_advisory_xact_lock(
    hashtextextended(p_business_id::text || ':' || p_booking_date::text, 0)
  );

  select coalesce(sum(b.party_size), 0)
    into v_booked
    from public.bookings b
   where b.business_id = p_business_id
     and b.booking_date = p_booking_date
     and b.status in ('pending', 'confirmed', 'seated')
     and b.booking_time < p_booking_time + make_interval(mins => v_duration)
     and b.booking_time + make_interval(mins => b.duration_minutes) > p_booking_time;

  if v_booked + p_party_size > v_capacity then
    raise exception 'That time is fully booked. Please choose another time';
  end if;

  v_status := case when v_auto then 'confirmed'::public.booking_status
                   else 'pending'::public.booking_status end;

  perform private.mark_trusted_write('bookings');

  insert into public.bookings (
    business_id, customer_id, status, party_size, booking_date, booking_time,
    duration_minutes, occasion, special_requests, contact_name, contact_phone,
    client_token, confirmed_at
  )
  values (
    p_business_id, v_uid, v_status, p_party_size, p_booking_date, p_booking_time,
    v_duration, v_occasion, v_notes, v_name, v_phone,
    p_client_token, case when v_auto then now() else null end
  )
  returning id, reference into v_id, v_reference;

  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id,
         'booking',
         case when v_auto then 'New reservation confirmed' else 'New reservation request' end,
         format(
           '%s · %s guest%s · %s at %s',
           v_name,
           p_party_size,
           case when p_party_size = 1 then '' else 's' end,
           to_char(p_booking_date, 'DD Mon'),
           to_char(p_booking_time, 'FMHH12:MI AM')
         ),
         jsonb_build_object(
           'booking_id', v_id,
           'business_id', p_business_id,
           'kind', case when v_auto then 'reservation_confirmed' else 'reservation_request' end
         )
    from public.business_memberships m
   where m.business_id = p_business_id
     and m.status = 'active'
     and m.role in ('owner', 'manager');

  if v_auto then
    insert into public.notifications (user_id, type, title, body, data)
    values (
      v_uid,
      'booking',
      'Your table is confirmed',
      format('%s confirmed your table for %s at %s.',
             v_business.name, to_char(p_booking_date, 'DD Mon'), to_char(p_booking_time, 'FMHH12:MI AM')),
      jsonb_build_object('booking_id', v_id, 'business_id', p_business_id, 'kind', 'reservation_confirmed')
    );
  end if;

  return jsonb_build_object(
    'id', v_id,
    'reference', v_reference,
    'status', v_status,
    'auto_confirmed', v_auto,
    'duration_minutes', v_duration,
    'duplicate', false
  );
end;
$$;

comment on function public.create_reservation(uuid, date, time, integer, text, text, text, text, uuid) is
  'Validated reservation creation. Checks publication, opening hours, slot alignment, lead time, party size and capacity under an advisory lock.';

-- ---------------------------------------------------------------------------
-- 7. Status transitions
-- ---------------------------------------------------------------------------
create or replace function public.review_reservation(
  p_booking_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking record;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_new_status public.booking_status;
begin
  if (select auth.uid()) is null then
    raise exception 'Please sign in';
  end if;
  if p_decision not in ('confirmed', 'declined') then
    raise exception 'Decision must be confirmed or declined';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Notes must be 500 characters or fewer';
  end if;

  select b.*, biz.name as business_name
    into v_booking
    from public.bookings b
    join public.businesses biz on biz.id = b.business_id
   where b.id = p_booking_id
   for update of b;

  if v_booking.id is null then
    raise exception 'Reservation not found';
  end if;
  if not private.is_business_member(
    v_booking.business_id,
    array['owner', 'manager']::public.membership_role[]
  ) then
    raise exception 'Only the restaurant can respond to this reservation';
  end if;
  if v_booking.status <> 'pending' then
    raise exception 'This reservation has already been handled';
  end if;

  v_new_status := p_decision::public.booking_status;

  perform private.mark_trusted_write('bookings');
  update public.bookings
     set status = v_new_status,
         confirmed_at = case when v_new_status = 'confirmed' then now() else confirmed_at end
   where id = p_booking_id;

  -- booking_status_history is written by the existing audit trigger.
  insert into public.notifications (user_id, type, title, body, data)
  values (
    v_booking.customer_id,
    'booking',
    case when v_new_status = 'confirmed' then 'Your table is confirmed' else 'Your reservation was declined' end,
    case when v_new_status = 'confirmed'
      then format('%s confirmed your table for %s at %s.',
                  v_booking.business_name,
                  to_char(v_booking.booking_date, 'DD Mon'),
                  to_char(v_booking.booking_time, 'FMHH12:MI AM'))
      else format('%s could not accept your reservation. %s',
                  v_booking.business_name,
                  coalesce(v_note, 'Please choose another time.'))
    end,
    jsonb_build_object(
      'booking_id', p_booking_id,
      'business_id', v_booking.business_id,
      'kind', case when v_new_status = 'confirmed' then 'reservation_confirmed' else 'reservation_declined' end
    )
  );

  return jsonb_build_object('id', p_booking_id, 'status', v_new_status);
end;
$$;

create or replace function public.update_reservation_status(
  p_booking_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking record;
begin
  if p_status not in ('seated', 'completed', 'no_show') then
    raise exception 'Status must be seated, completed or no_show';
  end if;

  select b.*, biz.name as business_name
    into v_booking
    from public.bookings b
    join public.businesses biz on biz.id = b.business_id
   where b.id = p_booking_id
   for update of b;

  if v_booking.id is null then
    raise exception 'Reservation not found';
  end if;
  if not private.is_business_member(
    v_booking.business_id,
    array['owner', 'manager']::public.membership_role[]
  ) then
    raise exception 'Only the restaurant can update this reservation';
  end if;
  if v_booking.status not in ('confirmed', 'seated') then
    raise exception 'Only confirmed reservations can be marked %', p_status;
  end if;
  if p_status = 'seated' and v_booking.status <> 'confirmed' then
    raise exception 'This reservation is already seated';
  end if;

  perform private.mark_trusted_write('bookings');
  update public.bookings
     set status = p_status::public.booking_status
   where id = p_booking_id;

  -- booking_status_history is written by the existing audit trigger.
  return jsonb_build_object('id', p_booking_id, 'status', p_status);
end;
$$;

create or replace function public.cancel_reservation(
  p_booking_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_booking record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_cutoff integer := 120;
  v_is_manager boolean;
  v_tz text;
begin
  if v_uid is null then
    raise exception 'Please sign in';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'Reason must be 500 characters or fewer';
  end if;

  select b.*, biz.name as business_name, biz.timezone
    into v_booking
    from public.bookings b
    join public.businesses biz on biz.id = b.business_id
   where b.id = p_booking_id
   for update of b;

  if v_booking.id is null then
    raise exception 'Reservation not found';
  end if;

  v_is_manager := private.is_business_member(
    v_booking.business_id,
    array['owner', 'manager']::public.membership_role[]
  );

  if v_booking.customer_id <> v_uid and not v_is_manager then
    raise exception 'You cannot change this reservation';
  end if;
  if v_booking.status not in ('pending', 'confirmed') then
    raise exception 'This reservation can no longer be cancelled';
  end if;

  if v_booking.customer_id = v_uid and not v_is_manager then
    select coalesce(s.cancellation_cutoff_minutes, 120)
      into v_cutoff
      from public.reservation_settings s
     where s.business_id = v_booking.business_id;
    v_cutoff := coalesce(v_cutoff, 120);

    v_tz := coalesce(nullif(v_booking.timezone, ''), 'Asia/Kolkata');
    if (v_booking.booking_date + v_booking.booking_time) at time zone v_tz
       < now() + make_interval(mins => v_cutoff) then
      raise exception 'This reservation can no longer be cancelled online. Please call the restaurant';
    end if;
  end if;

  perform private.mark_trusted_write('bookings');
  update public.bookings
     set status = 'cancelled',
         cancellation_reason = v_reason,
         cancelled_at = now()
   where id = p_booking_id;

  -- booking_status_history is written by the existing audit trigger.
  if v_booking.customer_id = v_uid and not v_is_manager then
    insert into public.notifications (user_id, type, title, body, data)
    select m.user_id,
           'booking',
           'Reservation cancelled',
           format('%s cancelled a table for %s at %s.',
                  v_booking.contact_name,
                  to_char(v_booking.booking_date, 'DD Mon'),
                  to_char(v_booking.booking_time, 'FMHH12:MI AM')),
           jsonb_build_object('booking_id', p_booking_id, 'business_id', v_booking.business_id, 'kind', 'reservation_cancelled')
      from public.business_memberships m
     where m.business_id = v_booking.business_id
       and m.status = 'active'
       and m.role in ('owner', 'manager');
  else
    insert into public.notifications (user_id, type, title, body, data)
    values (
      v_booking.customer_id,
      'booking',
      'Your reservation was cancelled',
      format('%s cancelled your table for %s at %s. %s',
             v_booking.business_name,
             to_char(v_booking.booking_date, 'DD Mon'),
             to_char(v_booking.booking_time, 'FMHH12:MI AM'),
             coalesce(v_reason, 'Please book another time.')),
      jsonb_build_object('booking_id', p_booking_id, 'business_id', v_booking.business_id, 'kind', 'reservation_cancelled')
    );
  end if;

  return jsonb_build_object('id', p_booking_id, 'status', 'cancelled');
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Reservation settings write
-- ---------------------------------------------------------------------------
create or replace function public.set_reservation_settings(
  p_business_id uuid,
  p_auto_confirm boolean default null,
  p_slot_interval_minutes integer default null,
  p_duration_minutes integer default null,
  p_slot_capacity integer default null,
  p_max_party_size integer default null,
  p_lead_time_minutes integer default null,
  p_max_days_ahead integer default null,
  p_cancellation_cutoff_minutes integer default null,
  p_cancellation_policy text default null,
  p_booking_available boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Please sign in';
  end if;

  select b.id into v_business_id
    from public.businesses b
   where b.id = p_business_id
     and private.is_business_member(
       b.id,
       array['owner', 'manager']::public.membership_role[]
     );
  if v_business_id is null then
    raise exception 'Only the restaurant owner can change reservation settings';
  end if;

  insert into public.reservation_settings (
    business_id, auto_confirm, slot_interval_minutes, duration_minutes,
    slot_capacity, max_party_size, lead_time_minutes, max_days_ahead,
    cancellation_cutoff_minutes, cancellation_policy
  )
  values (
    v_business_id,
    coalesce(p_auto_confirm, false),
    coalesce(p_slot_interval_minutes, 30),
    coalesce(p_duration_minutes, 90),
    coalesce(p_slot_capacity, 20),
    coalesce(p_max_party_size, 8),
    coalesce(p_lead_time_minutes, 60),
    coalesce(p_max_days_ahead, 30),
    coalesce(p_cancellation_cutoff_minutes, 120),
    nullif(btrim(coalesce(p_cancellation_policy, '')), '')
  )
  on conflict (business_id) do update set
    auto_confirm = coalesce(p_auto_confirm, reservation_settings.auto_confirm),
    slot_interval_minutes = coalesce(p_slot_interval_minutes, reservation_settings.slot_interval_minutes),
    duration_minutes = coalesce(p_duration_minutes, reservation_settings.duration_minutes),
    slot_capacity = coalesce(p_slot_capacity, reservation_settings.slot_capacity),
    max_party_size = coalesce(p_max_party_size, reservation_settings.max_party_size),
    lead_time_minutes = coalesce(p_lead_time_minutes, reservation_settings.lead_time_minutes),
    max_days_ahead = coalesce(p_max_days_ahead, reservation_settings.max_days_ahead),
    cancellation_cutoff_minutes = coalesce(p_cancellation_cutoff_minutes, reservation_settings.cancellation_cutoff_minutes),
    cancellation_policy = case
      when p_cancellation_policy is null then reservation_settings.cancellation_policy
      else nullif(btrim(p_cancellation_policy), '')
    end;

  if p_booking_available is not null then
    update public.businesses
       set booking_available = p_booking_available
     where id = v_business_id;
  end if;

  return (select to_jsonb(s) from public.reservation_settings s where s.business_id = v_business_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Privileges: reads stay RLS-governed, writes become RPC-only
-- ---------------------------------------------------------------------------
revoke insert, update on public.bookings from authenticated;
revoke insert, delete on public.booking_status_history from authenticated;

revoke all on function public.get_reservation_availability(uuid, date, integer) from public;
grant execute on function public.get_reservation_availability(uuid, date, integer) to anon, authenticated;

revoke all on function public.create_reservation(uuid, date, time, integer, text, text, text, text, uuid) from public, anon;
grant execute on function public.create_reservation(uuid, date, time, integer, text, text, text, text, uuid) to authenticated;

revoke all on function public.review_reservation(uuid, text, text) from public, anon;
grant execute on function public.review_reservation(uuid, text, text) to authenticated;

revoke all on function public.update_reservation_status(uuid, text) from public, anon;
grant execute on function public.update_reservation_status(uuid, text) to authenticated;

revoke all on function public.cancel_reservation(uuid, text) from public, anon;
grant execute on function public.cancel_reservation(uuid, text) to authenticated;

revoke all on function public.set_reservation_settings(uuid, boolean, integer, integer, integer, integer, integer, integer, integer, text, boolean) from public, anon;
grant execute on function public.set_reservation_settings(uuid, boolean, integer, integer, integer, integer, integer, integer, integer, text, boolean) to authenticated;
