-- ============================================================================
-- RADIUS — 00006: offers and redemptions
-- ============================================================================
-- An offer belongs to one business and is independent of menu prices and of
-- avg_cost_for_two. Public reading requires status = active *and* the current
-- time inside the offer window. Redemption counters are maintained by trigger
-- and cannot be edited by clients.
-- ============================================================================

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  title text not null,
  description text,
  offer_type public.offer_type not null,
  code text,
  discount_percent numeric(5, 2),
  discount_amount numeric(12, 2),
  max_discount_amount numeric(12, 2),
  min_order_amount numeric(12, 2) not null default 0,
  currency text not null default 'INR',
  terms text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  max_redemptions integer,
  redemption_count integer not null default 0,
  per_user_limit integer not null default 1,
  status public.offer_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offers_title_length check (char_length(title) between 1 and 120),
  constraint offers_description_length check (
    description is null or char_length(description) <= 1000
  ),
  constraint offers_terms_length check (terms is null or char_length(terms) <= 2000),
  constraint offers_discount_percent_range check (
    discount_percent is null or discount_percent between 0 and 100
  ),
  constraint offers_discount_amount_non_negative check (
    discount_amount is null or discount_amount >= 0
  ),
  constraint offers_max_discount_non_negative check (
    max_discount_amount is null or max_discount_amount >= 0
  ),
  constraint offers_min_order_non_negative check (min_order_amount >= 0),
  constraint offers_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint offers_window_order check (ends_at is null or ends_at > starts_at),
  constraint offers_redemption_count_non_negative check (redemption_count >= 0),
  constraint offers_max_redemptions_positive check (
    max_redemptions is null or max_redemptions > 0
  ),
  constraint offers_redemption_count_within_limit check (
    max_redemptions is null or redemption_count <= max_redemptions
  ),
  constraint offers_per_user_limit_range check (per_user_limit between 1 and 100),
  constraint offers_code_format check (
    code is null or code ~ '^[A-Za-z0-9_-]{3,40}$'
  ),
  constraint offers_percentage_needs_value check (
    offer_type <> 'percentage' or discount_percent is not null
  ),
  constraint offers_fixed_amount_needs_value check (
    offer_type <> 'fixed_amount' or discount_amount is not null
  )
);

comment on table public.offers is
  'Business offer. discount_percent/discount_amount are offer values, never menu prices.';

create index offers_business_idx on public.offers (business_id, status);
create index offers_public_idx
  on public.offers (business_id, starts_at, ends_at)
  where status = 'active';
create unique index offers_business_code_key
  on public.offers (business_id, lower(code))
  where code is not null;

create trigger offers_set_updated_at
  before update on public.offers
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- offer_redemptions
-- ---------------------------------------------------------------------------
create table public.offer_redemptions (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offers (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  status public.redemption_status not null default 'reserved',
  redemption_code text not null default (
    'RDS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  discount_applied numeric(12, 2) not null default 0,
  redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offer_redemptions_code_length check (
    char_length(redemption_code) between 4 and 40
  ),
  constraint offer_redemptions_discount_non_negative check (discount_applied >= 0),
  constraint offer_redemptions_code_key unique (redemption_code)
);

comment on table public.offer_redemptions is
  'A customer reserving/redeeming an offer. The venue marks it redeemed; counters are trigger-maintained.';

create index offer_redemptions_offer_idx on public.offer_redemptions (offer_id, status);
create index offer_redemptions_user_idx on public.offer_redemptions (user_id, created_at desc);

create trigger offer_redemptions_set_updated_at
  before update on public.offer_redemptions
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Protect counters from client edits
-- ---------------------------------------------------------------------------
create or replace function private.protect_offer_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_trusted_write() then
      new.redemption_count := 0;
      new.created_by := (select auth.uid());
    end if;
    return new;
  end if;

  if private.is_trusted_write() then
    return new;
  end if;

  if new.business_id is distinct from old.business_id then
    raise exception 'offers.business_id cannot be changed';
  end if;
  if new.created_by is distinct from old.created_by then
    raise exception 'offers.created_by cannot be changed';
  end if;
  if new.redemption_count is distinct from old.redemption_count then
    raise exception 'offer redemption counts are maintained by RADIUS';
  end if;

  return new;
end;
$$;

create trigger offers_protect_write
  before insert or update on public.offers
  for each row execute function private.protect_offer_write();

-- ---------------------------------------------------------------------------
-- Redemption rules: per-user limit, capacity and legal transitions
-- ---------------------------------------------------------------------------
create or replace function private.enforce_offer_redemption()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  offer_row public.offers%rowtype;
  used_by_user integer;
  trusted boolean := private.is_trusted_write();
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.user_id := (select auth.uid());
      new.status := 'reserved';
      new.redeemed_at := null;
      new.discount_applied := 0;
    end if;

    select * into offer_row
    from public.offers
    where id = new.offer_id
    for update;

    if not found then
      raise exception 'offer does not exist';
    end if;

    if not trusted and not private.is_business_public(offer_row.business_id) then
      raise exception 'this offer is not publicly available';
    end if;

    if offer_row.max_redemptions is not null
       and offer_row.redemption_count >= offer_row.max_redemptions then
      raise exception 'this offer has reached its redemption limit';
    end if;

    select count(*) into used_by_user
    from public.offer_redemptions
    where offer_id = new.offer_id
      and user_id = new.user_id
      and status in ('reserved', 'redeemed');

    if used_by_user >= offer_row.per_user_limit then
      raise exception 'this customer has reached the per-user redemption limit';
    end if;

    perform set_config('radius.internal_write', 'on', true);
    update public.offers
    set redemption_count = redemption_count + 1
    where id = new.offer_id;
    perform set_config('radius.internal_write', 'off', true);

    return new;
  end if;

  -- UPDATE ----------------------------------------------------------------
  if new.offer_id is distinct from old.offer_id
     or new.user_id is distinct from old.user_id
     or new.redemption_code is distinct from old.redemption_code
     or new.created_at is distinct from old.created_at then
    raise exception 'redemption identity fields cannot be changed';
  end if;

  if new.status is distinct from old.status then
    if not trusted then
      if not (
        (old.status = 'reserved' and new.status in ('redeemed', 'cancelled', 'expired'))
        or (old.status = 'redeemed' and new.status = 'cancelled')
      ) then
        raise exception 'invalid redemption status transition from % to %', old.status, new.status;
      end if;
    end if;

    if new.status = 'redeemed' and new.redeemed_at is null then
      new.redeemed_at := now();
    end if;

    if old.status in ('reserved', 'redeemed')
       and new.status in ('cancelled', 'expired') then
      perform set_config('radius.internal_write', 'on', true);
      update public.offers
      set redemption_count = greatest(redemption_count - 1, 0)
      where id = old.offer_id;
      perform set_config('radius.internal_write', 'off', true);
    end if;
  end if;

  if not trusted and new.discount_applied is distinct from old.discount_applied then
    if not private.is_business_member(
      (select o.business_id from public.offers o where o.id = old.offer_id),
      array['owner', 'manager', 'staff']::public.membership_role[]
    ) then
      raise exception 'only the venue can record an applied discount';
    end if;
  end if;

  return new;
end;
$$;

create trigger offer_redemptions_enforce_rules
  before insert or update on public.offer_redemptions
  for each row execute function private.enforce_offer_redemption();

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.offers enable row level security;
alter table public.offer_redemptions enable row level security;

create policy offers_select_public_or_member
  on public.offers for select
  to anon, authenticated
  using (
    (
      status = 'active'
      and starts_at <= now()
      and (ends_at is null or ends_at > now())
      and private.is_business_public(business_id)
    )
    or private.is_business_member(business_id)
  );

create policy offers_insert_manager
  on public.offers for insert
  to authenticated
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
    and created_by = (select auth.uid())
  );

create policy offers_update_manager
  on public.offers for update
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  )
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy offers_delete_manager
  on public.offers for delete
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy offer_redemptions_select_own_or_venue
  on public.offer_redemptions for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.offers o
      where o.id = offer_id
        and private.is_business_member(o.business_id)
    )
  );

create policy offer_redemptions_insert_own
  on public.offer_redemptions for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'reserved'
    and exists (
      select 1 from public.offers o
      where o.id = offer_id
        and o.status = 'active'
        and o.starts_at <= now()
        and (o.ends_at is null or o.ends_at > now())
        and private.is_business_public(o.business_id)
    )
  );

create policy offer_redemptions_update_venue
  on public.offer_redemptions for update
  to authenticated
  using (
    exists (
      select 1 from public.offers o
      where o.id = offer_id
        and private.is_business_member(o.business_id)
    )
  )
  with check (
    exists (
      select 1 from public.offers o
      where o.id = offer_id
        and private.is_business_member(o.business_id)
    )
  );
