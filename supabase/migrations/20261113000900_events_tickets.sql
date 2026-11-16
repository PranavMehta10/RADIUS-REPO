-- ============================================================================
-- RADIUS — 00009: events and tickets
-- ============================================================================
-- A business publishes events, each with one or more ticket types. Inventory
-- lives on ticket_types and is maintained by trigger from ticket_orders, so a
-- client can never oversell or edit quantity_sold.
--
-- Orders are created by customers in a pending/unpaid state. Unit price,
-- totals, payment state and refund state are derived server-side. Ticket rows
-- themselves are issued by the payment service (service_role); customers can
-- read their own tickets, never mint them.
--
-- No card numbers, CVV or gateway secrets are stored — only an opaque
-- payment_reference.
-- ============================================================================

create table public.events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  slug text not null,
  title text not null,
  description text,
  event_type public.event_type not null,
  status public.event_status not null default 'draft',
  starts_at timestamptz not null,
  ends_at timestamptz,
  timezone text not null default 'Asia/Kolkata',
  age_limit smallint,
  cover_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_slug_format check (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 2 and 100
  ),
  constraint events_title_length check (char_length(title) between 1 and 160),
  constraint events_description_length check (
    description is null or char_length(description) <= 4000
  ),
  constraint events_window_order check (ends_at is null or ends_at > starts_at),
  constraint events_age_limit_range check (age_limit is null or age_limit between 0 and 21)
);

comment on table public.events is
  'Dining, music, workshop and other ticketed events owned by a business.';

create unique index events_slug_key on public.events (lower(slug));
create index events_public_idx
  on public.events (starts_at)
  where status = 'published';
create index events_business_idx on public.events (business_id, starts_at desc);
create index events_status_idx on public.events (status);

create trigger events_set_updated_at
  before update on public.events
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- ticket_types — inventory and price tiers
-- ---------------------------------------------------------------------------
create table public.ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null,
  description text,
  price numeric(12, 2) not null default 0,
  currency text not null default 'INR',
  quantity_total integer not null,
  quantity_sold integer not null default 0,
  per_order_limit smallint not null default 6,
  sales_start_at timestamptz,
  sales_end_at timestamptz,
  is_active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ticket_types_name_length check (char_length(name) between 1 and 80),
  constraint ticket_types_description_length check (
    description is null or char_length(description) <= 1000
  ),
  constraint ticket_types_price_non_negative check (price >= 0),
  constraint ticket_types_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint ticket_types_quantity_total_positive check (quantity_total > 0),
  constraint ticket_types_quantity_sold_non_negative check (quantity_sold >= 0),
  constraint ticket_types_quantity_sold_within_total check (
    quantity_sold <= quantity_total
  ),
  constraint ticket_types_per_order_limit_range check (
    per_order_limit between 1 and 20
  ),
  constraint ticket_types_sales_window_order check (
    sales_end_at is null
    or sales_start_at is null
    or sales_end_at > sales_start_at
  ),
  constraint ticket_types_position_non_negative check (position >= 0),
  -- Target for composite foreign keys from orders and tickets.
  constraint ticket_types_id_event_key unique (id, event_id)
);

comment on table public.ticket_types is
  'Price tier with inventory. quantity_sold is trigger-maintained and never client-writable.';

create unique index ticket_types_event_name_key
  on public.ticket_types (event_id, lower(name));
create index ticket_types_event_position_idx
  on public.ticket_types (event_id, position);

create trigger ticket_types_set_updated_at
  before update on public.ticket_types
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- ticket_orders — customer purchase record
-- ---------------------------------------------------------------------------
create table public.ticket_orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null default (
    'TKT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
  ),
  event_id uuid not null references public.events (id) on delete restrict,
  ticket_type_id uuid not null,
  customer_id uuid not null references auth.users (id) on delete cascade,
  quantity smallint not null,
  unit_price numeric(12, 2) not null default 0,
  subtotal numeric(12, 2) not null default 0,
  fees numeric(12, 2) not null default 0,
  total_amount numeric(12, 2) not null default 0,
  currency text not null default 'INR',
  status public.order_status not null default 'pending',
  payment_status public.payment_status not null default 'unpaid',
  payment_method public.payment_method,
  payment_reference text,
  paid_at timestamptz,
  cancelled_at timestamptz,
  refund_status public.refund_status not null default 'none',
  refund_amount numeric(12, 2) not null default 0,
  refunded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ticket_orders_ticket_type_fk
    foreign key (ticket_type_id, event_id)
    references public.ticket_types (id, event_id)
    on delete restrict,
  constraint ticket_orders_quantity_range check (quantity between 1 and 20),
  constraint ticket_orders_unit_price_non_negative check (unit_price >= 0),
  constraint ticket_orders_subtotal_non_negative check (subtotal >= 0),
  constraint ticket_orders_fees_non_negative check (fees >= 0),
  constraint ticket_orders_total_non_negative check (total_amount >= 0),
  constraint ticket_orders_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint ticket_orders_refund_non_negative check (refund_amount >= 0),
  constraint ticket_orders_refund_within_total check (refund_amount <= total_amount),
  constraint ticket_orders_code_key unique (order_code)
);

comment on table public.ticket_orders is
  'Ticket purchase. Prices/totals/payment/refund fields are server-managed; payment_reference is opaque.';

create index ticket_orders_customer_idx
  on public.ticket_orders (customer_id, created_at desc);
create index ticket_orders_event_idx on public.ticket_orders (event_id, status);
create index ticket_orders_status_idx on public.ticket_orders (status);
create index ticket_orders_pending_idx
  on public.ticket_orders (ticket_type_id)
  where status = 'pending';

create trigger ticket_orders_set_updated_at
  before update on public.ticket_orders
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- tickets — issued admission records
-- ---------------------------------------------------------------------------
create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.ticket_orders (id) on delete cascade,
  event_id uuid not null,
  ticket_type_id uuid not null,
  ticket_code text not null default (
    'RDS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
  ),
  attendee_name text,
  status public.ticket_status not null default 'valid',
  issued_at timestamptz not null default now(),
  used_at timestamptz,
  created_at timestamptz not null default now(),
  constraint tickets_ticket_type_fk
    foreign key (ticket_type_id, event_id)
    references public.ticket_types (id, event_id)
    on delete restrict,
  constraint tickets_code_key unique (ticket_code),
  constraint tickets_attendee_name_length check (
    attendee_name is null or char_length(attendee_name) between 1 and 120
  ),
  constraint tickets_used_timestamp check (status <> 'used' or used_at is not null)
);

comment on table public.tickets is
  'Individual admission ticket issued by service_role after payment. Clients can read but never insert.';

create index tickets_order_idx on public.tickets (order_id);
create index tickets_event_idx on public.tickets (event_id, status);

-- ============================================================================
-- Visibility helpers
-- ============================================================================
create or replace function private.is_event_public(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.events e
    join public.businesses b on b.id = e.business_id
    where e.id = target_event_id
      and e.status = 'published'
      and b.status = 'published'
  );
$$;

comment on function private.is_event_public(uuid) is
  'True when the event and its business are published.';

-- ============================================================================
-- Write protection
-- ============================================================================
create or replace function private.protect_ticket_type_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_trusted_write() then
      new.quantity_sold := 0;
    end if;
    return new;
  end if;

  if private.is_trusted_write() then
    return new;
  end if;

  if new.event_id is distinct from old.event_id then
    raise exception 'ticket_types.event_id cannot be changed';
  end if;

  if new.quantity_sold is distinct from old.quantity_sold then
    raise exception 'ticket inventory is maintained by ticket orders';
  end if;

  if new.quantity_total < old.quantity_sold then
    raise exception 'quantity_total cannot be lower than tickets already sold';
  end if;

  return new;
end;
$$;

create trigger ticket_types_protect_write
  before insert or update on public.ticket_types
  for each row execute function private.protect_ticket_type_write();

create or replace function private.protect_ticket_order_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted boolean := private.is_trusted_write();
  tier public.ticket_types%rowtype;
  available integer;
  is_customer boolean;
  is_manager boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.customer_id := (select auth.uid());
      new.status := 'pending';
      new.payment_status := 'unpaid';
      new.payment_method := null;
      new.payment_reference := null;
      new.paid_at := null;
      new.cancelled_at := null;
      new.refund_status := 'none';
      new.refund_amount := 0;
      new.refunded_at := null;

      if not private.is_event_public(new.event_id) then
        raise exception 'tickets are only available for published events';
      end if;
    end if;

    select * into tier
    from public.ticket_types
    where id = new.ticket_type_id
      and event_id = new.event_id
    for update;

    if not found then
      raise exception 'ticket type does not belong to this event';
    end if;

    if not trusted and not tier.is_active then
      raise exception 'this ticket type is not on sale';
    end if;

    if not trusted
       and (tier.sales_start_at is not null and now() < tier.sales_start_at) then
      raise exception 'ticket sales have not started';
    end if;

    if not trusted
       and (tier.sales_end_at is not null and now() >= tier.sales_end_at) then
      raise exception 'ticket sales have ended';
    end if;

    if not trusted and new.quantity > tier.per_order_limit then
      raise exception 'at most % tickets can be bought per order', tier.per_order_limit;
    end if;

    available := tier.quantity_total - tier.quantity_sold;
    if new.quantity > available then
      raise exception 'only % tickets remain for this tier', available;
    end if;

    if not trusted then
      new.unit_price := tier.price;
      new.currency := tier.currency;
      new.subtotal := round(tier.price * new.quantity, 2);
      new.fees := 0;
      new.total_amount := new.subtotal;
    end if;

    perform set_config('radius.internal_write', 'on', true);
    update public.ticket_types
    set quantity_sold = quantity_sold + new.quantity
    where id = new.ticket_type_id;
    perform set_config('radius.internal_write', 'off', true);

    return new;
  end if;

  -- UPDATE ----------------------------------------------------------------
  if new.event_id is distinct from old.event_id
     or new.ticket_type_id is distinct from old.ticket_type_id
     or new.customer_id is distinct from old.customer_id
     or new.order_code is distinct from old.order_code
     or new.created_at is distinct from old.created_at then
    raise exception 'ticket order identity fields cannot be changed';
  end if;

  is_customer := old.customer_id = (select auth.uid());
  is_manager := private.is_business_member(
    (select e.business_id from public.events e where e.id = old.event_id)
  );

  if not trusted then
    if new.unit_price is distinct from old.unit_price
       or new.subtotal is distinct from old.subtotal
       or new.fees is distinct from old.fees
       or new.total_amount is distinct from old.total_amount
       or new.currency is distinct from old.currency
       or new.payment_status is distinct from old.payment_status
       or new.payment_method is distinct from old.payment_method
       or new.payment_reference is distinct from old.payment_reference
       or new.paid_at is distinct from old.paid_at
       or new.refund_status is distinct from old.refund_status
       or new.refund_amount is distinct from old.refund_amount
       or new.refunded_at is distinct from old.refunded_at then
      raise exception 'ticket order payment and pricing fields are managed by the payment service';
    end if;

    if new.quantity is distinct from old.quantity then
      raise exception 'ticket quantity cannot be changed; cancel and rebook instead';
    end if;

    if not is_customer and not is_manager then
      raise exception 'only the customer or a venue manager can change this order';
    end if;

    if new.status is distinct from old.status then
      if not (old.status = 'pending' and new.status = 'cancelled') then
        raise exception 'orders can only be cancelled while pending; refunds are handled by the payment service';
      end if;
    end if;
  end if;

  if new.status = 'cancelled' and new.cancelled_at is null then
    new.cancelled_at := now();
  end if;

  -- Release inventory when an order is cancelled/refunded/failed.
  if old.status in ('pending', 'paid')
     and new.status in ('cancelled', 'refunded', 'failed') then
    perform set_config('radius.internal_write', 'on', true);
    update public.ticket_types
    set quantity_sold = greatest(quantity_sold - old.quantity, 0)
    where id = old.ticket_type_id;
    perform set_config('radius.internal_write', 'off', true);
  end if;

  return new;
end;
$$;

create trigger ticket_orders_protect_write
  before insert or update on public.ticket_orders
  for each row execute function private.protect_ticket_order_write();

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.events enable row level security;
alter table public.ticket_types enable row level security;
alter table public.ticket_orders enable row level security;
alter table public.tickets enable row level security;

-- events
create policy events_select_public_or_member
  on public.events for select
  to anon, authenticated
  using (
    (status = 'published' and private.is_business_public(business_id))
    or created_by = (select auth.uid())
    or private.is_business_member(business_id)
  );

create policy events_insert_manager
  on public.events for insert
  to authenticated
  with check (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
    and created_by = (select auth.uid())
    and status in ('draft', 'published')
  );

create policy events_update_manager
  on public.events for update
  to authenticated
  using (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  )
  with check (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

create policy events_delete_manager
  on public.events for delete
  to authenticated
  using (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

-- ticket_types
create policy ticket_types_select_public_or_member
  on public.ticket_types for select
  to anon, authenticated
  using (
    (is_active = true and private.is_event_public(event_id))
    or exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(e.business_id)
    )
  );

create policy ticket_types_insert_manager
  on public.ticket_types for insert
  to authenticated
  with check (
    exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(
          e.business_id,
          array['owner', 'manager']::public.membership_role[]
        )
    )
  );

create policy ticket_types_update_manager
  on public.ticket_types for update
  to authenticated
  using (
    exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(
          e.business_id,
          array['owner', 'manager']::public.membership_role[]
        )
    )
  )
  with check (
    exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(
          e.business_id,
          array['owner', 'manager']::public.membership_role[]
        )
    )
  );

create policy ticket_types_delete_manager
  on public.ticket_types for delete
  to authenticated
  using (
    exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(
          e.business_id,
          array['owner', 'manager']::public.membership_role[]
        )
    )
  );

-- ticket_orders
create policy ticket_orders_select_own_or_venue
  on public.ticket_orders for select
  to authenticated
  using (
    customer_id = (select auth.uid())
    or exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(e.business_id)
    )
  );

create policy ticket_orders_insert_customer
  on public.ticket_orders for insert
  to authenticated
  with check (
    customer_id = (select auth.uid())
    and status = 'pending'
    and payment_status = 'unpaid'
    and refund_status = 'none'
    and paid_at is null
    and payment_reference is null
    and private.is_event_public(event_id)
  );

create policy ticket_orders_update_own_or_venue
  on public.ticket_orders for update
  to authenticated
  using (
    customer_id = (select auth.uid())
    or exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(e.business_id)
    )
  )
  with check (
    customer_id = (select auth.uid())
    or exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(e.business_id)
    )
  );

-- tickets: read-only for clients, issued by service_role.
create policy tickets_select_own_or_venue
  on public.tickets for select
  to authenticated
  using (
    exists (
      select 1 from public.ticket_orders o
      where o.id = order_id
        and (
          o.customer_id = (select auth.uid())
          or exists (
            select 1 from public.events e
            where e.id = o.event_id
              and private.is_business_member(e.business_id)
          )
        )
    )
  );
