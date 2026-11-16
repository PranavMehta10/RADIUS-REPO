-- ============================================================================
-- RADIUS — 00004: menus
-- ============================================================================
-- Menus are normalised into sections and items. An item references both its
-- section and its business, and a composite foreign key guarantees the two
-- always agree. Portion information is optional and only shown when provided
-- by the venue (quantity, unit, free-form label and servings).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- menu_sections
-- ---------------------------------------------------------------------------
create table public.menu_sections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  title text not null,
  description text,
  position integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_sections_title_length check (char_length(title) between 1 and 80),
  constraint menu_sections_description_length check (
    description is null or char_length(description) <= 300
  ),
  constraint menu_sections_position_non_negative check (position >= 0),
  -- Required as the target of menu_items' composite foreign key.
  constraint menu_sections_id_business_key unique (id, business_id)
);

comment on table public.menu_sections is
  'A named menu section (Small plates, Desserts, ...) owned by one business.';

create unique index menu_sections_business_title_key
  on public.menu_sections (business_id, lower(title));
create index menu_sections_business_position_idx
  on public.menu_sections (business_id, position);

create trigger menu_sections_set_updated_at
  before update on public.menu_sections
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- menu_items
-- ---------------------------------------------------------------------------
create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null,
  business_id uuid not null,
  name text not null,
  description text,
  price numeric(12, 2) not null,
  currency text not null default 'INR',
  is_available boolean not null default true,
  is_signature boolean not null default false,
  dietary_tags text[] not null default '{}',
  spice_level smallint,
  portion_quantity numeric(8, 2),
  portion_unit text,
  portion_label text,
  servings smallint,
  image_path text,
  image_alt text,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_items_section_fk
    foreign key (section_id, business_id)
    references public.menu_sections (id, business_id)
    on delete cascade,
  constraint menu_items_name_length check (char_length(name) between 1 and 120),
  constraint menu_items_description_length check (
    description is null or char_length(description) <= 1000
  ),
  constraint menu_items_price_non_negative check (price >= 0),
  constraint menu_items_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint menu_items_spice_level_range check (
    spice_level is null or spice_level between 0 and 3
  ),
  constraint menu_items_portion_quantity_positive check (
    portion_quantity is null or portion_quantity > 0
  ),
  constraint menu_items_portion_unit_valid check (
    portion_unit is null
    or portion_unit in ('g', 'kg', 'ml', 'l', 'piece', 'slice', 'plate', 'bowl', 'serving', 'custom')
  ),
  constraint menu_items_portion_label_length check (
    portion_label is null or char_length(portion_label) between 1 and 80
  ),
  constraint menu_items_servings_range check (
    servings is null or servings between 1 and 100
  ),
  constraint menu_items_position_non_negative check (position >= 0)
);

comment on table public.menu_items is
  'Individual dish with its own price. price, businesses.avg_cost_for_two and offers.discount are three separate concepts.';

comment on column public.menu_items.portion_unit is
  'Only set by the venue. Use custom together with portion_label for house-specific sizes.';

create index menu_items_section_position_idx on public.menu_items (section_id, position);
create index menu_items_business_idx on public.menu_items (business_id);
create index menu_items_name_idx on public.menu_items (lower(name));
create index menu_items_available_idx
  on public.menu_items (business_id)
  where is_available = true;

create trigger menu_items_set_updated_at
  before update on public.menu_items
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Visibility helper: an item is public when its section is active and the
-- business is published.
-- ---------------------------------------------------------------------------
create or replace function private.is_menu_section_public(target_section_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.menu_sections s
    join public.businesses b on b.id = s.business_id
    where s.id = target_section_id
      and s.is_active = true
      and b.status = 'published'
  );
$$;

comment on function private.is_menu_section_public(uuid) is
  'True when the section is active and its business is published.';

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.menu_sections enable row level security;
alter table public.menu_items enable row level security;

create policy menu_sections_select_visible
  on public.menu_sections for select
  to anon, authenticated
  using (
    (is_active = true and private.is_business_public(business_id))
    or private.is_business_member(business_id)
  );

create policy menu_sections_insert_manager
  on public.menu_sections for insert
  to authenticated
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy menu_sections_update_manager
  on public.menu_sections for update
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  )
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy menu_sections_delete_manager
  on public.menu_sections for delete
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy menu_items_select_visible
  on public.menu_items for select
  to anon, authenticated
  using (
    private.is_menu_section_public(section_id)
    or private.is_business_member(business_id)
  );

create policy menu_items_insert_manager
  on public.menu_items for insert
  to authenticated
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy menu_items_update_manager
  on public.menu_items for update
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  )
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy menu_items_delete_manager
  on public.menu_items for delete
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );
