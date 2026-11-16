-- ============================================================================
-- RADIUS — 00005: reservations (bookings) and status history
-- ============================================================================
-- A booking is created by the customer in a pending, unpaid state. Only the
-- server may write payment/refund fields; customers can cancel, and business
-- owners/managers can move a booking through its lifecycle. Every status
-- change is recorded in booking_status_history by a trigger, so clients can
-- never forge history.
-- ============================================================================

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references auth.users (id) on delete cascade,
  status public.booking_status not null default 'pending',
  party_size smallint not null,
  booking_date date not null,
  booking_time time not null,
  duration_minutes smallint not null default 90,
  occasion text,
  special_requests text,
  contact_name text not null,
  contact_phone text not null,
  table_preference text,
  deposit_amount numeric(12, 2) not null default 0,
  total_amount numeric(12, 2) not null default 0,
  currency text not null default 'INR',
  payment_status public.payment_status not null default 'unpaid',
  payment_method public.payment_method,
  payment_reference text,
  paid_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  refund_status public.refund_status not null default 'none',
  refund_amount numeric(12, 2) not null default 0,
  refunded_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bookings_party_size_range check (party_size between 1 and 50),
  constraint bookings_duration_range check (duration_minutes between 15 and 480),
  constraint bookings_contact_name_length check (
    char_length(contact_name) between 1 and 100
  ),
  constraint bookings_contact_phone_length check (
    char_length(contact_phone) between 5 and 20
  ),
  constraint bookings_special_requests_length check (
    special_requests is null or char_length(special_requests) <= 1000
  ),
  constraint bookings_occasion_length check (
    occasion is null or char_length(occasion) <= 80
  ),
  constraint bookings_deposit_non_negative check (deposit_amount >= 0),
  constraint bookings_total_non_negative check (total_amount >= 0),
  constraint bookings_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint bookings_refund_non_negative check (refund_amount >= 0),
  constraint bookings_refund_within_total check (refund_amount <= total_amount)
);

comment on table public.bookings is
  'Table reservation. Payment/refund columns are server-managed; see private.protect_booking_write().';

comment on column public.bookings.payment_reference is
  'Opaque gateway reference only. Raw card numbers, CVV or other payment secrets are never stored.';

create index bookings_customer_idx on public.bookings (customer_id, created_at desc);
create index bookings_business_date_idx
  on public.bookings (business_id, booking_date, booking_time);
create index bookings_status_idx on public.bookings (status);
create index bookings_business_pending_idx
  on public.bookings (business_id, booking_date)
  where status in ('pending', 'confirmed');

-- ---------------------------------------------------------------------------
-- booking_status_history — append-only audit trail
-- ---------------------------------------------------------------------------
create table public.booking_status_history (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  from_status public.booking_status,
  to_status public.booking_status not null,
  changed_by uuid references auth.users (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  constraint booking_status_history_note_length check (
    note is null or char_length(note) <= 500
  )
);

comment on table public.booking_status_history is
  'Append-only booking audit trail written by trigger. Clients have no insert/update/delete policy.';

create index booking_status_history_booking_idx
  on public.booking_status_history (booking_id, created_at);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create trigger bookings_set_updated_at
  before update on public.bookings
  for each row execute function private.set_updated_at();

-- ============================================================================
-- Write protection
-- ============================================================================
create or replace function private.protect_booking_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted boolean := private.is_trusted_write();
  is_customer boolean;
  is_manager boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      -- Clients cannot create pre-paid or confirmed bookings.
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

      if not exists (
        select 1 from public.businesses b
        where b.id = new.business_id
          and b.status = 'published'
          and b.booking_available = true
      ) then
        raise exception 'this business is not accepting bookings';
      end if;
    end if;
    return new;
  end if;

  -- UPDATE ----------------------------------------------------------------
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

create trigger bookings_protect_write
  before insert or update on public.bookings
  for each row execute function private.protect_booking_write();

-- ---------------------------------------------------------------------------
-- Audit trigger
-- ---------------------------------------------------------------------------
create or replace function private.log_booking_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.booking_status_history (booking_id, from_status, to_status, changed_by)
    values (new.id, null, new.status, (select auth.uid()));
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.booking_status_history (booking_id, from_status, to_status, changed_by)
    values (new.id, old.status, new.status, (select auth.uid()));
  end if;

  return new;
end;
$$;

create trigger bookings_log_status
  after insert or update of status on public.bookings
  for each row execute function private.log_booking_status();

-- ---------------------------------------------------------------------------
-- Visibility helper
-- ---------------------------------------------------------------------------
create or replace function private.can_view_booking(target_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.bookings b
    where b.id = target_booking_id
      and (
        b.customer_id = (select auth.uid())
        or private.is_business_member(b.business_id)
      )
  );
$$;

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.bookings enable row level security;
alter table public.booking_status_history enable row level security;

create policy bookings_select_customer_or_member
  on public.bookings for select
  to authenticated
  using (
    customer_id = (select auth.uid())
    or private.is_business_member(business_id)
  );

create policy bookings_insert_customer
  on public.bookings for insert
  to authenticated
  with check (
    customer_id = (select auth.uid())
    and status = 'pending'
    and payment_status = 'unpaid'
    and refund_status = 'none'
    and paid_at is null
    and payment_reference is null
    and private.is_business_public(business_id)
  );

create policy bookings_update_customer_or_manager
  on public.bookings for update
  to authenticated
  using (
    customer_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  )
  with check (
    customer_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

-- Clients cannot delete bookings; they cancel them so history is preserved.
create policy booking_status_history_select_visible
  on public.booking_status_history for select
  to authenticated
  using (private.can_view_booking(booking_id));
