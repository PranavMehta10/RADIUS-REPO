-- ============================================================================
-- RADIUS — 00002: accounts, businesses and permissions
-- ============================================================================
-- One Supabase Auth identity per person. A customer profile is private; a
-- business is public once published; membership rows are the only source of
-- business authority. Ownership cannot be self-granted:
--   * the first owner is bootstrapped from businesses.created_by, exactly once;
--   * afterwards only an existing owner can grant the owner role;
--   * members can never change their own role;
--   * a business always keeps at least one active owner.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- profiles — one private customer profile per auth user
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  display_name text not null default 'RADIUS member',
  bio text,
  avatar_path text,
  avatar_crop jsonb,
  phone text,
  date_of_birth date,
  city text,
  locale text not null default 'en-IN',
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (
    username is null or username ~ '^[a-z0-9_]{3,30}$'
  ),
  constraint profiles_display_name_length check (
    char_length(display_name) between 1 and 80
  ),
  constraint profiles_bio_length check (bio is null or char_length(bio) <= 500),
  constraint profiles_phone_length check (
    phone is null or char_length(phone) between 5 and 20
  ),
  constraint profiles_avatar_path_length check (
    avatar_path is null or char_length(avatar_path) between 1 and 400
  ),
  constraint profiles_avatar_crop_object check (
    avatar_crop is null or jsonb_typeof(avatar_crop) = 'object'
  ),
  constraint profiles_preferences_object check (jsonb_typeof(preferences) = 'object')
);

comment on table public.profiles is
  'Private customer profile, one row per auth.users row. Public fields are exposed through public.public_profiles.';

create unique index profiles_username_key
  on public.profiles (lower(username))
  where username is not null;

create index profiles_city_idx on public.profiles (lower(city));

-- ---------------------------------------------------------------------------
-- businesses — restaurants, cafes, bars, venues and experiences
-- ---------------------------------------------------------------------------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  slug text not null,
  name text not null,
  business_type public.business_type not null,
  status public.business_status not null default 'draft',
  tagline text,
  description text,
  cuisine text,
  price_level smallint,
  avg_cost_for_two numeric(12, 2),
  currency text not null default 'INR',
  phone text,
  email text,
  website text,
  instagram text,
  address_line1 text,
  address_line2 text,
  locality text,
  sector text,
  city text not null,
  state text,
  postal_code text,
  country text not null default 'India',
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  timezone text not null default 'Asia/Kolkata',
  hours jsonb,
  vibes text[] not null default '{}',
  is_verified boolean not null default false,
  rating_avg numeric(3, 2) not null default 0,
  review_count integer not null default 0,
  booking_available boolean not null default false,
  cover_path text,
  logo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint businesses_slug_format check (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 2 and 80
  ),
  constraint businesses_name_length check (char_length(name) between 1 and 120),
  constraint businesses_tagline_length check (
    tagline is null or char_length(tagline) <= 160
  ),
  constraint businesses_description_length check (
    description is null or char_length(description) <= 4000
  ),
  constraint businesses_price_level_range check (
    price_level is null or price_level between 1 and 4
  ),
  constraint businesses_avg_cost_non_negative check (
    avg_cost_for_two is null or avg_cost_for_two >= 0
  ),
  constraint businesses_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint businesses_latitude_range check (
    latitude is null or latitude between -90 and 90
  ),
  constraint businesses_longitude_range check (
    longitude is null or longitude between -180 and 180
  ),
  constraint businesses_coordinates_pair check (
    (latitude is null) = (longitude is null)
  ),
  constraint businesses_rating_range check (rating_avg between 0 and 5),
  constraint businesses_review_count_non_negative check (review_count >= 0),
  constraint businesses_hours_object check (
    hours is null or jsonb_typeof(hours) = 'object'
  )
);

comment on table public.businesses is
  'Public business listing. avg_cost_for_two is independent of menu item prices and offers.';

create unique index businesses_slug_key on public.businesses (lower(slug));
create index businesses_status_idx on public.businesses (status);
create index businesses_published_idx
  on public.businesses (city, rating_avg desc)
  where status = 'published';
create index businesses_type_idx on public.businesses (business_type);
create index businesses_city_idx on public.businesses (lower(city));
create index businesses_locality_idx on public.businesses (lower(locality));
create index businesses_sector_idx on public.businesses (lower(sector));
create index businesses_rating_idx on public.businesses (rating_avg desc);
create index businesses_geo_idx on public.businesses (latitude, longitude);
create index businesses_vibes_idx on public.businesses using gin (vibes);

-- ---------------------------------------------------------------------------
-- business_memberships — users and the businesses they may act for
-- ---------------------------------------------------------------------------
create table public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.membership_role not null,
  status public.membership_status not null default 'invited',
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_memberships_business_user_key unique (business_id, user_id)
);

comment on table public.business_memberships is
  'Connects auth users to businesses. owner > manager > staff; only active rows grant access.';

create index business_memberships_user_idx
  on public.business_memberships (user_id, status);
create index business_memberships_business_idx
  on public.business_memberships (business_id, role);
create index business_memberships_active_idx
  on public.business_memberships (business_id, user_id)
  where status = 'active';

-- ---------------------------------------------------------------------------
-- creator_profiles — optional creator capability on the same auth identity
-- ---------------------------------------------------------------------------
create table public.creator_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  display_name text not null,
  bio text,
  avatar_path text,
  niche text[] not null default '{}',
  city text,
  portfolio_url text,
  instagram_handle text,
  youtube_handle text,
  follower_count integer not null default 0,
  status public.creator_status not null default 'pending',
  is_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_profiles_display_name_length check (
    char_length(display_name) between 1 and 80
  ),
  constraint creator_profiles_bio_length check (
    bio is null or char_length(bio) <= 1000
  ),
  constraint creator_profiles_follower_count_non_negative check (follower_count >= 0),
  constraint creator_profiles_handles_length check (
    (instagram_handle is null or char_length(instagram_handle) <= 60)
    and (youtube_handle is null or char_length(youtube_handle) <= 60)
  )
);

comment on table public.creator_profiles is
  'Optional creator profile linked to an existing auth user. Not a separate login.';

create index creator_profiles_status_idx
  on public.creator_profiles (status)
  where status = 'active';
create index creator_profiles_niche_idx on public.creator_profiles using gin (niche);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create trigger businesses_set_updated_at
  before update on public.businesses
  for each row execute function private.set_updated_at();

create trigger business_memberships_set_updated_at
  before update on public.business_memberships
  for each row execute function private.set_updated_at();

create trigger creator_profiles_set_updated_at
  before update on public.creator_profiles
  for each row execute function private.set_updated_at();

-- ============================================================================
-- Permission helpers (SECURITY DEFINER so policies never recurse through RLS)
-- ============================================================================

create or replace function private.is_business_member(
  target_business_id uuid,
  allowed_roles public.membership_role[] default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.business_memberships m
    where m.business_id = target_business_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and (allowed_roles is null or m.role = any (allowed_roles))
  );
$$;

comment on function private.is_business_member(uuid, public.membership_role[]) is
  'True when the current user has one of allowed_roles (any active role when null) on the business.';

create or replace function private.business_has_members(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.business_memberships m
    where m.business_id = target_business_id
  );
$$;

comment on function private.business_has_members(uuid) is
  'Used once during onboarding to bootstrap the first owner.';

create or replace function private.is_business_public(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.businesses b
    where b.id = target_business_id
      and b.status = 'published'
  );
$$;

comment on function private.is_business_public(uuid) is
  'True when the business profile is published and safe for anonymous reading.';

-- ---------------------------------------------------------------------------
-- Protected platform-managed columns
-- ---------------------------------------------------------------------------
create or replace function private.protect_business_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_trusted_write() then
    return new;
  end if;

  if new.created_by is distinct from old.created_by then
    raise exception 'businesses.created_by cannot be changed';
  end if;

  if new.is_verified is distinct from old.is_verified then
    raise exception 'business verification is managed by RADIUS';
  end if;

  if new.rating_avg is distinct from old.rating_avg
     or new.review_count is distinct from old.review_count then
    raise exception 'business rating fields are maintained from reviews';
  end if;

  return new;
end;
$$;

create trigger businesses_protect_write
  before update on public.businesses
  for each row execute function private.protect_business_write();

create or replace function private.protect_creator_profile_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_trusted_write() then
      new.status := 'pending';
      new.is_verified := false;
    end if;
    return new;
  end if;

  if private.is_trusted_write() then
    return new;
  end if;

  if new.user_id is distinct from old.user_id then
    raise exception 'creator_profiles.user_id cannot be changed';
  end if;

  if new.status is distinct from old.status then
    raise exception 'creator verification status is managed by RADIUS';
  end if;

  if new.is_verified is distinct from old.is_verified then
    raise exception 'creator verification is managed by RADIUS';
  end if;

  return new;
end;
$$;

create trigger creator_profiles_protect_write
  before insert or update on public.creator_profiles
  for each row execute function private.protect_creator_profile_write();

-- ---------------------------------------------------------------------------
-- Membership guard: prevents privilege escalation and orphaned businesses
-- ---------------------------------------------------------------------------
create or replace function private.enforce_membership_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  other_owners integer;
begin
  if private.is_trusted_write() then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Only an existing owner can grant ownership, except for the one-time
    -- bootstrap where the business creator claims the first owner seat.
    if new.role = 'owner' then
      if not private.is_business_member(
        new.business_id,
        array['owner']::public.membership_role[]
      ) then
        if not (
          new.user_id = (select auth.uid())
          and new.status = 'active'
          and not private.business_has_members(new.business_id)
          and exists (
            select 1 from public.businesses b
            where b.id = new.business_id
              and b.created_by = (select auth.uid())
          )
        ) then
          raise exception 'only an owner can grant the owner role';
        end if;
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.business_id is distinct from old.business_id
       or new.user_id is distinct from old.user_id then
      raise exception 'membership business and user cannot be changed';
    end if;

    if new.role is distinct from old.role
       or new.status is distinct from old.status then
      if old.user_id = (select auth.uid()) then
        if new.role is distinct from old.role then
          raise exception 'members cannot change their own role';
        end if;
        -- The only self-service status change is accepting an invitation.
        if not (old.status = 'invited' and new.status = 'active') then
          raise exception 'members cannot change their own membership status';
        end if;
      else
        if old.role = 'owner' or new.role = 'owner' then
          if not private.is_business_member(
            old.business_id,
            array['owner']::public.membership_role[]
          ) then
            raise exception 'only an owner can change an owner membership';
          end if;
        else
          if not private.is_business_member(
            old.business_id,
            array['owner', 'manager']::public.membership_role[]
          ) then
            raise exception 'only an owner or manager can manage the team';
          end if;
        end if;
      end if;
    end if;

    -- Never leave a business without an active owner.
    if old.role = 'owner' and old.status = 'active'
       and (new.role <> 'owner' or new.status <> 'active') then
      select count(*) into other_owners
      from public.business_memberships
      where business_id = old.business_id
        and role = 'owner'
        and status = 'active'
        and id <> old.id;

      if other_owners = 0 then
        raise exception 'a business must keep at least one active owner';
      end if;
    end if;

    return new;
  end if;

  -- DELETE
  if old.role = 'owner'
     and not private.is_business_member(
       old.business_id,
       array['owner']::public.membership_role[]
     ) then
    raise exception 'only an owner can remove an owner membership';
  end if;

  if old.role = 'owner' and old.status = 'active' then
    select count(*) into other_owners
    from public.business_memberships
    where business_id = old.business_id
      and role = 'owner'
      and status = 'active'
      and id <> old.id;

    if other_owners = 0 then
      raise exception 'a business must keep at least one active owner';
    end if;
  end if;

  return old;
end;
$$;

create trigger business_memberships_enforce_write
  before insert or update or delete on public.business_memberships
  for each row execute function private.enforce_membership_write();

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_memberships enable row level security;
alter table public.creator_profiles enable row level security;

-- profiles: private. Only the owner can read or write the full row.
create policy profiles_select_own
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()));

create policy profiles_insert_own
  on public.profiles for insert
  to authenticated
  with check (id = (select auth.uid()));

create policy profiles_update_own
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- businesses: published rows are public; drafts are visible to the creator
-- and to active members only.
create policy businesses_select_public_or_member
  on public.businesses for select
  to anon, authenticated
  using (
    status = 'published'
    or created_by = (select auth.uid())
    or private.is_business_member(id)
  );

create policy businesses_insert_creator
  on public.businesses for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and status in ('draft', 'pending_review', 'published')
    and is_verified = false
    and rating_avg = 0
    and review_count = 0
  );

create policy businesses_update_manager
  on public.businesses for update
  to authenticated
  using (private.is_business_member(id, array['owner', 'manager']::public.membership_role[]))
  with check (private.is_business_member(id, array['owner', 'manager']::public.membership_role[]));

create policy businesses_delete_owner
  on public.businesses for delete
  to authenticated
  using (private.is_business_member(id, array['owner']::public.membership_role[]));

-- business_memberships: members see their own seat; owners and managers see
-- the team. Owners grant ownership, managers may add manager/staff.
create policy business_memberships_select_team
  on public.business_memberships for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

create policy business_memberships_insert_authorised
  on public.business_memberships for insert
  to authenticated
  with check (
    private.is_business_member(business_id, array['owner']::public.membership_role[])
    or (
      private.is_business_member(business_id, array['manager']::public.membership_role[])
      and role in ('manager', 'staff')
    )
    or (
      user_id = (select auth.uid())
      and role = 'owner'
      and status = 'active'
      and not private.business_has_members(business_id)
      and exists (
        select 1 from public.businesses b
        where b.id = business_id
          and b.created_by = (select auth.uid())
      )
    )
  );

create policy business_memberships_update_authorised
  on public.business_memberships for update
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  )
  with check (
    user_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

create policy business_memberships_delete_authorised
  on public.business_memberships for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

-- creator_profiles: active profiles are public, otherwise only the owner.
create policy creator_profiles_select_public_or_own
  on public.creator_profiles for select
  to anon, authenticated
  using (
    status = 'active'
    or user_id = (select auth.uid())
  );

create policy creator_profiles_insert_own
  on public.creator_profiles for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy creator_profiles_update_own
  on public.creator_profiles for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy creator_profiles_delete_own
  on public.creator_profiles for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Public projection of profiles (safe columns only)
-- ---------------------------------------------------------------------------
-- Views default to the owner's privileges, so this projection deliberately
-- bypasses profiles RLS while exposing only display fields. Private columns
-- (phone, date_or_birth, preferences) are never part of the view.
create view public.public_profiles
with (security_barrier = true)
as
select
  id,
  username,
  display_name,
  bio,
  avatar_path,
  avatar_crop,
  city,
  created_at
from public.profiles;

comment on view public.public_profiles is
  'Public display fields for a customer. Use this view for review/post authors; never select public.profiles directly for other users.';
