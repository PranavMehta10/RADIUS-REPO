-- ============================================================================
-- RADIUS — 15000400: staff PII boundary + masked operations surface
-- ============================================================================
-- Ordinary staff (and anything not owner/manager + the owning customer) must
-- never see customer identity, contact details, booking notes, payment refs,
-- ticket codes or redemption codes. Owners/managers keep raw access.
-- Depends on: 20261115000300_listing_approval.sql, 20261113000500_bookings.sql,
--             20261113000600_offers.sql, 20261113000900_events_tickets.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tighten base-table RLS: venue visibility == owner/manager or customer
-- ---------------------------------------------------------------------------
drop policy if exists bookings_select_customer_or_member on public.bookings;
create policy bookings_select_customer_or_member
  on public.bookings for select to authenticated
  using (
    customer_id = (select auth.uid())
    or private.is_business_member(
         business_id,
         array['owner', 'manager']::public.membership_role[]
       )
  );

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
        or private.is_business_member(
             b.business_id,
             array['owner', 'manager']::public.membership_role[]
           )
      )
  );
$$;

drop policy if exists ticket_orders_select_own_or_venue on public.ticket_orders;
create policy ticket_orders_select_own_or_venue
  on public.ticket_orders for select to authenticated
  using (
    customer_id = (select auth.uid())
    or exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(
              e.business_id,
              array['owner', 'manager']::public.membership_role[]
            )
    )
  );

drop policy if exists ticket_orders_update_own_or_venue on public.ticket_orders;
create policy ticket_orders_update_own_or_venue
  on public.ticket_orders for update to authenticated
  using (
    customer_id = (select auth.uid())
    or exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(
              e.business_id,
              array['owner', 'manager']::public.membership_role[]
            )
    )
  )
  with check (
    customer_id = (select auth.uid())
    or exists (
      select 1 from public.events e
      where e.id = event_id
        and private.is_business_member(
              e.business_id,
              array['owner', 'manager']::public.membership_role[]
            )
    )
  );

drop policy if exists tickets_select_own_or_venue on public.tickets;
create policy tickets_select_own_or_venue
  on public.tickets for select to authenticated
  using (
    exists (
      select 1 from public.ticket_orders o
      where o.id = order_id
        and (
          o.customer_id = (select auth.uid())
          or exists (
            select 1 from public.events e
            where e.id = o.event_id
              and private.is_business_member(
                    e.business_id,
                    array['owner', 'manager']::public.membership_role[]
                  )
          )
        )
    )
  );

drop policy if exists offer_redemptions_select_own_or_venue on public.offer_redemptions;
create policy offer_redemptions_select_own_or_venue
  on public.offer_redemptions for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.offers o
      where o.id = offer_id
        and private.is_business_member(
              o.business_id,
              array['owner', 'manager']::public.membership_role[]
            )
    )
  );

drop policy if exists offer_redemptions_update_venue on public.offer_redemptions;
create policy offer_redemptions_update_venue
  on public.offer_redemptions for update to authenticated
  using (
    exists (
      select 1 from public.offers o
      where o.id = offer_id
        and private.is_business_member(
              o.business_id,
              array['owner', 'manager']::public.membership_role[]
            )
    )
  )
  with check (
    exists (
      select 1 from public.offers o
      where o.id = offer_id
        and private.is_business_member(
              o.business_id,
              array['owner', 'manager']::public.membership_role[]
            )
    )
  );

drop policy if exists campaign_applications_select_creator_or_business on public.campaign_applications;
create policy campaign_applications_select_creator_or_business
  on public.campaign_applications for select to authenticated
  using (
    creator_id = (select auth.uid())
    or exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id
        and private.is_business_member(
              c.business_id,
              array['owner', 'manager']::public.membership_role[]
            )
    )
  );

-- Clients never get UPDATE/DELETE on raw tickets (issued by service_role); enforced by absence.
-- ============================================================================
-- 2. Masked staff views (security_barrier)
-- ============================================================================
create or replace view public.staff_bookings
with (security_barrier = true) as
select
  b.id              as booking_id,
  b.business_id,
  b.status,
  b.booking_date,
  b.booking_time,
  b.duration_minutes,
  b.party_size,
  b.table_preference,
  b.payment_status,
  b.created_at
from public.bookings b
where exists (
  select 1
  from public.business_memberships m
  where m.business_id = b.business_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and m.role in ('owner', 'manager', 'staff')
);

comment on view public.staff_bookings is
  'Venue operations view: no customer_id, contact name/phone, notes, deposits/totals, or payment references.';

create or replace view public.staff_booking_status_history
with (security_barrier = true) as
select
  h.booking_id,
  b.business_id,
  h.from_status,
  h.to_status,
  h.created_at
from public.booking_status_history h
join public.bookings b on b.id = h.booking_id
where exists (
  select 1
  from public.business_memberships m
  where m.business_id = b.business_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and m.role in ('owner', 'manager', 'staff')
);

comment on view public.staff_booking_status_history is
  'Masked transition view: status and time only. No actor, no free text.';

create or replace view public.staff_ticket_orders
with (security_barrier = true) as
select
  o.id              as order_id,
  o.order_code,
  o.event_id,
  o.ticket_type_id,
  o.quantity,
  o.status,
  o.payment_status,
  o.created_at,
  e.business_id
from public.ticket_orders o
join public.events e on e.id = o.event_id
where exists (
  select 1
  from public.business_memberships m
  where m.business_id = e.business_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and m.role in ('owner', 'manager', 'staff')
);

comment on view public.staff_ticket_orders is
  'Venue ticket order view: order_code and status only. No customer or payment details.';

create or replace view public.staff_tickets
with (security_barrier = true) as
select
  t.id              as ticket_id,
  t.event_id,
  t.ticket_type_id,
  t.status,
  t.issued_at,
  t.used_at,
  e.business_id
from public.tickets t
join public.events e on e.id = t.event_id
where exists (
  select 1
  from public.business_memberships m
  where m.business_id = e.business_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and m.role in ('owner', 'manager', 'staff')
);

comment on view public.staff_tickets is
  'Door/admission view: admission state only. No ticket code, attendee name or order details.';

create or replace view public.staff_offer_redemptions
with (security_barrier = true) as
select
  r.id              as redemption_id,
  r.offer_id,
  o.title           as offer_title,
  o.business_id,
  r.status,
  r.redeemed_at,
  r.created_at,
  b.booking_date,
  b.booking_time,
  b.party_size
from public.offer_redemptions r
join public.offers o on o.id = r.offer_id
left join public.bookings b on b.id = r.booking_id
where exists (
  select 1
  from public.business_memberships m
  where m.business_id = o.business_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and m.role in ('owner', 'manager', 'staff')
);

comment on view public.staff_offer_redemptions is
  'Counter view: offer, status, booking slot, party size only. No user_id, code or discount internals.';

grant select on
  public.staff_bookings,
  public.staff_booking_status_history,
  public.staff_ticket_orders,
  public.staff_tickets,
  public.staff_offer_redemptions
to authenticated;

-- ============================================================================
-- 3. Narrow operations: door check-in and counter redemption
-- ============================================================================
create or replace function public.staff_consume_ticket(p_ticket_code text)
returns table (
  ticket_id     uuid,
  event_id      uuid,
  status        public.ticket_status,
  used_at       timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code     text := trim(p_ticket_code);
  v_business uuid;
  v_rows     integer;
begin
  if v_code is null or char_length(v_code) < 8 then
    raise exception 'invalid ticket code';
  end if;

  select e.business_id into v_business
  from public.tickets t
  join public.events e on e.id = t.event_id
  where t.ticket_code = v_code;

  if v_business is null then
    raise exception 'ticket code not recognised';
  end if;

  if not private.is_business_member(
         v_business,
         array['owner', 'manager', 'staff']::public.membership_role[]) then
    raise exception 'not authorised for this venue';
  end if;

  update public.tickets t
     set status = 'used', used_at = now()
   where t.ticket_code = v_code
     and t.status = 'valid'
  returning t.id, t.event_id, t.status, t.used_at
  into ticket_id, event_id, status, used_at;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    if exists (select 1 from public.tickets t
               where t.ticket_code = v_code and t.status = 'used') then
      raise exception 'ticket already used';
    end if;
    raise exception 'ticket is not valid for entry';
  end if;
end;
$$;

revoke all on function public.staff_consume_ticket(text) from public, anon;
grant execute on function public.staff_consume_ticket(text) to authenticated;

create or replace function public.staff_redeem_offer(p_redemption_code text)
returns table (
  redemption_id uuid,
  offer_id      uuid,
  offer_title   text,
  status        public.redemption_status,
  redeemed_at   timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code     text := trim(p_redemption_code);
  v_business uuid;
  v_rows     integer;
begin
  if v_code is null or char_length(v_code) < 8 then
    raise exception 'invalid redemption code';
  end if;

  select o.business_id into v_business
  from public.offer_redemptions r
  join public.offers o on o.id = r.offer_id
  where r.redemption_code = v_code;

  if v_business is null then
    raise exception 'redemption code not recognised';
  end if;

  if not private.is_business_member(
         v_business,
         array['owner', 'manager', 'staff']::public.membership_role[]) then
    raise exception 'not authorised for this venue';
  end if;

  update public.offer_redemptions r
     set status = 'redeemed', redeemed_at = now()
   where r.redemption_code = v_code
     and r.status = 'reserved'
  returning r.id,
            r.offer_id,
            (select o.title from public.offers o where o.id = r.offer_id),
            r.status,
            r.redeemed_at
  into redemption_id, offer_id, offer_title, status, redeemed_at;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'this redemption is not pending (replay or already processed)';
  end if;
end;
$$;

revoke all on function public.staff_redeem_offer(text) from public, anon;
grant execute on function public.staff_redeem_offer(text) to authenticated;

-- ============================================================================
-- 4. F1 — end-of-life orders invalidate valid tickets
-- ============================================================================
create or replace function private.invalidate_tickets_on_order_end()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status
     and old.status in ('pending', 'paid')
     and new.status in ('cancelled', 'refunded', 'failed') then
    update public.tickets t
       set status = case
                      when old.status = 'paid' and new.status = 'refunded' then 'refunded'
                      else 'cancelled'
                    end
     where t.order_id = new.id
       and t.status = 'valid';
  end if;
  return new;
end;
$$;

revoke all on function private.invalidate_tickets_on_order_end() from public, anon, authenticated, service_role;

create trigger ticket_orders_invalidate_tickets
  after update of status on public.ticket_orders
  for each row execute function private.invalidate_tickets_on_order_end();
