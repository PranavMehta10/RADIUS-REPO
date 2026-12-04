-- ============================================================================
-- RADIUS — 20261122000300: dine-in food ordering
-- ============================================================================
-- Customer dine-in ordering: a signed-in customer sends a menu order to one
-- published venue; the venue moves it through placed -> accepted -> preparing
-- -> ready -> completed, and may cancel before it is ready. The customer may
-- cancel only while the order is still placed or accepted.
--
-- All writes go through SECURITY DEFINER RPCs that re-read the menu and price
-- every line from public.menu_items. Clients never send prices, totals or
-- status. Tables carry SELECT-only grants, so direct INSERT/UPDATE is refused
-- even before RLS is considered; RLS then limits reads to the ordering
-- customer and the venue's active members.
--
-- Idempotency: (customer_id, client_token) is unique, so a retried submission
-- returns the original order instead of duplicating it.
--
-- Depends on: 20261113000400_menus.sql, 20261113001200_safety_notifications.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Status enum + notification type
-- ---------------------------------------------------------------------------
alter type public.notification_type add value if not exists 'order';

create type public.food_order_status as enum (
  'placed',
  'accepted',
  'preparing',
  'ready',
  'completed',
  'cancelled'
);

-- ---------------------------------------------------------------------------
-- 2. food_orders
-- ---------------------------------------------------------------------------
create table public.food_orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default (
    'FD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  ),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references auth.users (id) on delete cascade,
  status public.food_order_status not null default 'placed',
  note text,
  item_count smallint not null default 0,
  subtotal numeric(12, 2) not null default 0,
  total_amount numeric(12, 2) not null default 0,
  currency text not null default 'INR',
  client_token uuid,
  cancellation_reason text,
  accepted_at timestamptz,
  ready_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint food_orders_note_length check (note is null or char_length(note) <= 500),
  constraint food_orders_cancel_reason_length check (
    cancellation_reason is null or char_length(cancellation_reason) <= 300
  ),
  constraint food_orders_item_count_range check (item_count between 0 and 200),
  constraint food_orders_subtotal_non_negative check (subtotal >= 0),
  constraint food_orders_total_non_negative check (total_amount >= 0),
  constraint food_orders_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint food_orders_unique_client_token unique (customer_id, client_token)
);

comment on table public.food_orders is
  'Dine-in menu order. Written only by public.place_food_order / advance_food_order / cancel_food_order.';
comment on column public.food_orders.reference is
  'Short customer-facing order reference, e.g. FD-1A2B3C4D.';
comment on column public.food_orders.client_token is
  'Idempotency token from the client. Unique per customer.';

create index food_orders_business_created_idx
  on public.food_orders (business_id, created_at desc);
create index food_orders_customer_created_idx
  on public.food_orders (customer_id, created_at desc);

create trigger food_orders_set_updated_at
  before update on public.food_orders
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. food_order_items — priced snapshot taken from the menu at order time
-- ---------------------------------------------------------------------------
create table public.food_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.food_orders (id) on delete cascade,
  menu_item_id uuid references public.menu_items (id) on delete set null,
  name text not null,
  unit_price numeric(12, 2) not null,
  quantity smallint not null,
  line_total numeric(12, 2) not null,
  note text,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  constraint food_order_items_name_length check (char_length(name) between 1 and 120),
  constraint food_order_items_quantity_range check (quantity between 1 and 20),
  constraint food_order_items_price_non_negative check (unit_price >= 0),
  constraint food_order_items_line_total_non_negative check (line_total >= 0),
  constraint food_order_items_note_length check (note is null or char_length(note) <= 140),
  constraint food_order_items_position_non_negative check (position >= 0)
);

comment on table public.food_order_items is
  'Immutable snapshot of an ordered dish. name/unit_price are copied from the menu at order time.';

create index food_order_items_order_idx on public.food_order_items (order_id, position);

-- ---------------------------------------------------------------------------
-- 4. food_order_status_history — append-only, trigger-written
-- ---------------------------------------------------------------------------
create table public.food_order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.food_orders (id) on delete cascade,
  from_status public.food_order_status,
  to_status public.food_order_status not null,
  changed_by uuid references auth.users (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  constraint food_order_status_history_note_length check (
    note is null or char_length(note) <= 300
  )
);

comment on table public.food_order_status_history is
  'Append-only order audit trail written by trigger. Clients have no insert/update/delete grant or policy.';

create index food_order_status_history_order_idx
  on public.food_order_status_history (order_id, created_at);

create or replace function private.log_food_order_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.food_order_status_history (order_id, from_status, to_status, changed_by)
    values (new.id, null, new.status, (select auth.uid()));
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.food_order_status_history (order_id, from_status, to_status, changed_by)
    values (new.id, old.status, new.status, (select auth.uid()));
  end if;

  return new;
end;
$$;

create trigger food_orders_log_status
  after insert or update of status on public.food_orders
  for each row execute function private.log_food_order_status();

-- ---------------------------------------------------------------------------
-- 5. Read helpers + RLS
-- ---------------------------------------------------------------------------
create or replace function private.can_view_food_order(target_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.food_orders o
    where o.id = target_order_id
      and (
        o.customer_id = (select auth.uid())
        or private.is_business_member(o.business_id)
      )
  );
$$;

comment on function private.can_view_food_order(uuid) is
  'True when the caller placed the order or belongs to its venue.';

alter table public.food_orders enable row level security;
alter table public.food_order_items enable row level security;
alter table public.food_order_status_history enable row level security;

create policy food_orders_select_customer_or_member
  on public.food_orders for select
  to authenticated
  using (
    customer_id = (select auth.uid())
    or private.is_business_member(business_id)
  );

create policy food_order_items_select_visible
  on public.food_order_items for select
  to authenticated
  using (private.can_view_food_order(order_id));

create policy food_order_status_history_select_visible
  on public.food_order_status_history for select
  to authenticated
  using (private.can_view_food_order(order_id));

-- No insert/update/delete policies anywhere above: writes are RPC-only.

-- ---------------------------------------------------------------------------
-- 6. Venue-facing masked view
-- ---------------------------------------------------------------------------
create view public.staff_dine_in_orders as
select
  o.id            as order_id,
  o.reference,
  o.business_id,
  o.status,
  o.item_count,
  o.total_amount,
  o.currency,
  o.note,
  o.created_at,
  o.updated_at
from public.food_orders o
where private.is_business_member(o.business_id);

comment on view public.staff_dine_in_orders is
  'Venue dine-in order board: reference, status, counts and total only. No customer identity or payment data.';

-- ---------------------------------------------------------------------------
-- 7. place_food_order
-- ---------------------------------------------------------------------------
create or replace function public.place_food_order(
  p_business_id uuid,
  p_items jsonb,
  p_note text default null,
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
  v_item jsonb;
  v_menu record;
  v_qty integer;
  v_item_note text;
  v_order_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_lines integer;
  v_count integer := 0;
  v_total numeric(12, 2) := 0;
  v_currency text := 'INR';
  v_order_id uuid;
  v_reference text;
  v_existing record;
begin
  if v_uid is null then
    raise exception 'Please sign in to place an order';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Add something to your order';
  end if;
  v_lines := jsonb_array_length(p_items);
  if v_lines = 0 then
    raise exception 'Add something to your order';
  end if;
  if v_lines > 50 then
    raise exception 'An order can have at most 50 lines';
  end if;
  if v_order_note is not null and char_length(v_order_note) > 500 then
    raise exception 'Order notes must be 500 characters or fewer';
  end if;

  select b.id, b.name, b.status, b.approval_status
    into v_business
    from public.businesses b
   where b.id = p_business_id;

  if v_business.id is null then
    raise exception 'This restaurant is not available';
  end if;
  if v_business.status <> 'published' or v_business.approval_status <> 'approved' then
    raise exception 'This restaurant is not taking orders right now';
  end if;

  -- Idempotent retry: same customer + token returns the order already placed.
  if p_client_token is not null then
    select o.id, o.reference, o.status, o.item_count, o.total_amount, o.currency
      into v_existing
      from public.food_orders o
     where o.customer_id = v_uid
       and o.client_token = p_client_token;
    if v_existing.id is not null then
      return jsonb_build_object(
        'id', v_existing.id,
        'reference', v_existing.reference,
        'status', v_existing.status,
        'item_count', v_existing.item_count,
        'total_amount', v_existing.total_amount,
        'currency', v_existing.currency,
        'duplicate', true
      );
    end if;
  end if;

  insert into public.food_orders (business_id, customer_id, note, client_token)
  values (p_business_id, v_uid, v_order_note, p_client_token)
  returning id, reference into v_order_id, v_reference;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'That order contains an invalid item';
    end if;

    begin
      v_qty := (v_item ->> 'quantity')::integer;
    exception when others then
      raise exception 'Choose how many of each dish you want';
    end;

    if v_qty is null or v_qty < 1 or v_qty > 20 then
      raise exception 'Each dish must be between 1 and 20';
    end if;

    v_item_note := nullif(btrim(coalesce(v_item ->> 'note', '')), '');
    if v_item_note is not null and char_length(v_item_note) > 140 then
      raise exception 'Dish notes must be 140 characters or fewer';
    end if;

    begin
      select mi.id, mi.name, mi.price, mi.currency, mi.is_available, s.is_active
        into v_menu
        from public.menu_items mi
        join public.menu_sections s on s.id = mi.section_id
       where mi.id = (v_item ->> 'menu_item_id')::uuid
         and mi.business_id = p_business_id;
    exception when others then
      raise exception 'That order contains an invalid dish';
    end;

    if v_menu.id is null then
      raise exception 'A dish in your order is no longer on this menu';
    end if;
    if v_menu.is_available is not true or v_menu.is_active is not true then
      raise exception '% is unavailable right now', v_menu.name;
    end if;

    v_currency := v_menu.currency;
    v_total := v_total + (v_menu.price * v_qty);

    insert into public.food_order_items (
      order_id, menu_item_id, name, unit_price, quantity, line_total, note, position
    )
    values (
      v_order_id, v_menu.id, v_menu.name, v_menu.price, v_qty,
      v_menu.price * v_qty, v_item_note, v_count
    );

    v_count := v_count + 1;
  end loop;

  update public.food_orders
     set item_count = v_count,
         subtotal = v_total,
         total_amount = v_total,
         currency = v_currency
   where id = v_order_id;

  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id,
         'order'::public.notification_type,
         'New dine-in order',
         format('%s · %s item%s · %s',
                v_reference,
                v_count,
                case when v_count = 1 then '' else 's' end,
                to_char(v_total, 'FM999999990.00')),
         jsonb_build_object(
           'order_id', v_order_id,
           'business_id', p_business_id,
           'kind', 'food_order_placed'
         )
    from public.business_memberships m
   where m.business_id = p_business_id
     and m.status = 'active';

  insert into public.notifications (user_id, type, title, body, data)
  values (
    v_uid,
    'order'::public.notification_type,
    'Order sent to the kitchen',
    format('%s received your order %s.', v_business.name, v_reference),
    jsonb_build_object('order_id', v_order_id, 'business_id', p_business_id, 'kind', 'food_order_placed')
  );

  return jsonb_build_object(
    'id', v_order_id,
    'reference', v_reference,
    'status', 'placed',
    'item_count', v_count,
    'total_amount', v_total,
    'currency', v_currency,
    'duplicate', false
  );
end;
$$;

comment on function public.place_food_order(uuid, jsonb, text, uuid) is
  'Validated dine-in order creation. Prices and names are read from the menu; items must be available and belong to the venue.';

-- ---------------------------------------------------------------------------
-- 8. advance_food_order — venue-side transitions
-- ---------------------------------------------------------------------------
create or replace function public.advance_food_order(
  p_order_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_copy text;
begin
  if (select auth.uid()) is null then
    raise exception 'Please sign in';
  end if;
  if p_status not in ('accepted', 'preparing', 'ready', 'completed', 'cancelled') then
    raise exception 'Unknown order status';
  end if;

  select o.*, b.name as business_name
    into v_order
    from public.food_orders o
    join public.businesses b on b.id = o.business_id
   where o.id = p_order_id
   for update of o;

  if v_order.id is null then
    raise exception 'Order not found';
  end if;
  if not private.is_business_member(v_order.business_id) then
    raise exception 'Only the restaurant can update this order';
  end if;
  if not (
       (v_order.status = 'placed' and p_status in ('accepted', 'cancelled'))
    or (v_order.status = 'accepted' and p_status in ('preparing', 'cancelled'))
    or (v_order.status = 'preparing' and p_status = 'ready')
    or (v_order.status = 'ready' and p_status = 'completed')
  ) then
    raise exception 'An order that is % cannot be marked %', v_order.status, p_status;
  end if;

  update public.food_orders
     set status = p_status::public.food_order_status,
         accepted_at = case when p_status = 'accepted' then now() else accepted_at end,
         ready_at = case when p_status = 'ready' then now() else ready_at end,
         completed_at = case when p_status = 'completed' then now() else completed_at end,
         cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end,
         cancellation_reason = case
           when p_status = 'cancelled' then coalesce(cancellation_reason, 'Cancelled by the restaurant')
           else cancellation_reason
         end
   where id = p_order_id;

  v_copy := case p_status
    when 'accepted' then format('%s accepted your order %s.', v_order.business_name, v_order.reference)
    when 'preparing' then format('%s started preparing order %s.', v_order.business_name, v_order.reference)
    when 'ready' then format('Order %s is ready at %s.', v_order.reference, v_order.business_name)
    when 'completed' then format('Order %s is complete. Enjoy.', v_order.reference)
    else format('%s cancelled order %s.', v_order.business_name, v_order.reference)
  end;

  insert into public.notifications (user_id, type, title, body, data)
  values (
    v_order.customer_id,
    'order'::public.notification_type,
    case p_status
      when 'accepted' then 'Order accepted'
      when 'preparing' then 'Being prepared'
      when 'ready' then 'Order ready'
      when 'completed' then 'Order complete'
      else 'Order cancelled'
    end,
    v_copy,
    jsonb_build_object(
      'order_id', p_order_id,
      'business_id', v_order.business_id,
      'kind', 'food_order_' || p_status
    )
  );

  return jsonb_build_object('id', p_order_id, 'status', p_status);
end;
$$;

comment on function public.advance_food_order(uuid, text) is
  'Venue-side status transitions for a dine-in order: placed->accepted|cancelled, accepted->preparing|cancelled, preparing->ready, ready->completed.';

-- ---------------------------------------------------------------------------
-- 9. cancel_food_order — customer-side cancellation
-- ---------------------------------------------------------------------------
create or replace function public.cancel_food_order(
  p_order_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_order record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_uid is null then
    raise exception 'Please sign in';
  end if;
  if v_reason is not null and char_length(v_reason) > 300 then
    raise exception 'Reason must be 300 characters or fewer';
  end if;

  select o.*, b.name as business_name
    into v_order
    from public.food_orders o
    join public.businesses b on b.id = o.business_id
   where o.id = p_order_id
   for update of o;

  if v_order.id is null then
    raise exception 'Order not found';
  end if;
  if v_order.customer_id <> v_uid then
    raise exception 'Only the customer who placed this order can cancel it';
  end if;
  if v_order.status not in ('placed', 'accepted') then
    raise exception 'This order can no longer be cancelled';
  end if;

  update public.food_orders
     set status = 'cancelled',
         cancelled_at = now(),
         cancellation_reason = v_reason
   where id = p_order_id;

  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id,
         'order'::public.notification_type,
         'Order cancelled by the customer',
         format('%s was cancelled. It is no longer in the kitchen queue.', v_order.reference),
         jsonb_build_object(
           'order_id', p_order_id,
           'business_id', v_order.business_id,
           'kind', 'food_order_cancelled'
         )
    from public.business_memberships m
   where m.business_id = v_order.business_id
     and m.status = 'active';

  return jsonb_build_object('id', p_order_id, 'status', 'cancelled');
end;
$$;

comment on function public.cancel_food_order(uuid, text) is
  'Customer cancellation, only while the order is placed or accepted.';

-- ---------------------------------------------------------------------------
-- 10. Grants: SELECT-only reads, no direct writes, RPC-only mutations
-- ---------------------------------------------------------------------------
revoke all privileges
  on table public.food_orders,
           public.food_order_items,
           public.food_order_status_history,
           public.staff_dine_in_orders
  from public, anon, authenticated;

grant select on table public.food_orders,
                     public.food_order_items,
                     public.food_order_status_history,
                     public.staff_dine_in_orders
  to authenticated;

revoke all on function public.place_food_order(uuid, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function public.advance_food_order(uuid, text) from public, anon, authenticated;
revoke all on function public.cancel_food_order(uuid, text) from public, anon, authenticated;

grant execute on function public.place_food_order(uuid, jsonb, text, uuid) to authenticated;
grant execute on function public.advance_food_order(uuid, text) to authenticated;
grant execute on function public.cancel_food_order(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Self-check
-- ---------------------------------------------------------------------------
do $$
declare
  v_rel text;
begin
  foreach v_rel in array array[
    'food_orders', 'food_order_items', 'food_order_status_history', 'staff_dine_in_orders'
  ] loop
    if has_table_privilege('anon', format('public.%I', v_rel), 'SELECT')
       or has_table_privilege('anon', format('public.%I', v_rel), 'INSERT')
       or has_table_privilege('anon', format('public.%I', v_rel), 'UPDATE')
       or has_table_privilege('anon', format('public.%I', v_rel), 'DELETE') then
      raise exception 'order hardening failed: anon still has privileges on %', v_rel;
    end if;

    if has_table_privilege('authenticated', format('public.%I', v_rel), 'SELECT') is not true then
      raise exception 'order hardening failed: authenticated lost SELECT on %', v_rel;
    end if;

    if has_table_privilege('authenticated', format('public.%I', v_rel), 'INSERT')
       or has_table_privilege('authenticated', format('public.%I', v_rel), 'UPDATE')
       or has_table_privilege('authenticated', format('public.%I', v_rel), 'DELETE') then
      raise exception 'order hardening failed: authenticated can write % directly', v_rel;
    end if;
  end loop;

  if has_function_privilege('anon', 'public.place_food_order(uuid, jsonb, text, uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.advance_food_order(uuid, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.cancel_food_order(uuid, text)', 'EXECUTE') then
    raise exception 'order hardening failed: anon can execute order RPCs';
  end if;
end;
$$;
