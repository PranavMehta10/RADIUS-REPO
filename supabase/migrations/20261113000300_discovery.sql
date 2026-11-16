-- ============================================================================
-- RADIUS — 00003: discovery — categories, media and facilities
-- ============================================================================
-- Public discovery reads only published businesses. Categories are curated by
-- the platform (no client writes). Galleries and facilities belong to a
-- business and are writable by its owners and managers only.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- categories — curated taxonomy (seeded separately, see supabase/seed.sql)
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  name text not null,
  description text,
  icon text,
  image_path text,
  position integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_slug_format check (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 2 and 60
  ),
  constraint categories_name_length check (char_length(name) between 1 and 80),
  constraint categories_description_length check (
    description is null or char_length(description) <= 300
  ),
  constraint categories_position_non_negative check (position >= 0)
);

comment on table public.categories is
  'Platform-curated discovery categories (Restaurants, Cafes, Live music, ...). Read-only for app clients.';

create unique index categories_slug_key on public.categories (lower(slug));
create index categories_active_position_idx
  on public.categories (position)
  where is_active = true;

create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- business_categories — many-to-many, with one primary category per business
-- ---------------------------------------------------------------------------
create table public.business_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete restrict,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  constraint business_categories_business_category_key unique (business_id, category_id)
);

comment on table public.business_categories is
  'Categories attached to a business; is_primary marks the headline category.';

create unique index business_categories_one_primary_idx
  on public.business_categories (business_id)
  where is_primary = true;

create index business_categories_category_idx
  on public.business_categories (category_id);

-- ---------------------------------------------------------------------------
-- business_media — images and videos stored in Supabase Storage
-- ---------------------------------------------------------------------------
create table public.business_media (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  media_type public.media_type not null,
  storage_path text not null,
  alt_text text,
  caption text,
  mime_type text,
  width integer,
  height integer,
  duration_seconds integer,
  file_size_bytes bigint,
  position integer not null default 0,
  is_cover boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint business_media_storage_path_length check (
    char_length(storage_path) between 1 and 500
  ),
  constraint business_media_dimensions check (
    (width is null or width > 0) and (height is null or height > 0)
  ),
  constraint business_media_duration check (
    duration_seconds is null or duration_seconds >= 0
  ),
  constraint business_media_file_size check (
    file_size_bytes is null or file_size_bytes >= 0
  ),
  constraint business_media_video_duration check (
    media_type <> 'video' or duration_seconds is not null
  ),
  constraint business_media_position_non_negative check (position >= 0)
);

comment on table public.business_media is
  'Business gallery. Only Storage paths and metadata are stored; media bytes live in Supabase Storage.';

create index business_media_business_idx on public.business_media (business_id, position);
create unique index business_media_one_cover_idx
  on public.business_media (business_id)
  where is_cover = true;

-- ---------------------------------------------------------------------------
-- business_facilities — amenities surfaced in filters and on the profile
-- ---------------------------------------------------------------------------
create table public.business_facilities (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  facility text not null,
  is_available boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_facilities_facility_length check (
    char_length(facility) between 1 and 64
  ),
  constraint business_facilities_note_length check (
    note is null or char_length(note) <= 200
  ),
  constraint business_facilities_business_facility_key unique (business_id, facility)
);

comment on table public.business_facilities is
  'Known facility labels such as Parking, Wi-Fi, Outdoor seating, Wheelchair access.';

create index business_facilities_business_idx on public.business_facilities (business_id);
create index business_facilities_facility_idx on public.business_facilities (lower(facility));

create trigger business_facilities_set_updated_at
  before update on public.business_facilities
  for each row execute function private.set_updated_at();

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.categories enable row level security;
alter table public.business_categories enable row level security;
alter table public.business_media enable row level security;
alter table public.business_facilities enable row level security;

-- categories: public read, platform managed (service_role bypasses RLS).
create policy categories_select_active
  on public.categories for select
  to anon, authenticated
  using (is_active = true);

-- business_categories
create policy business_categories_select_visible
  on public.business_categories for select
  to anon, authenticated
  using (
    private.is_business_public(business_id)
    or private.is_business_member(business_id)
  );

create policy business_categories_insert_manager
  on public.business_categories for insert
  to authenticated
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy business_categories_update_manager
  on public.business_categories for update
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  )
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy business_categories_delete_manager
  on public.business_categories for delete
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

-- business_media
create policy business_media_select_visible
  on public.business_media for select
  to anon, authenticated
  using (
    private.is_business_public(business_id)
    or private.is_business_member(business_id)
  );

create policy business_media_insert_manager
  on public.business_media for insert
  to authenticated
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy business_media_update_manager
  on public.business_media for update
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  )
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy business_media_delete_manager
  on public.business_media for delete
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

-- business_facilities
create policy business_facilities_select_visible
  on public.business_facilities for select
  to anon, authenticated
  using (
    private.is_business_public(business_id)
    or private.is_business_member(business_id)
  );

create policy business_facilities_insert_manager
  on public.business_facilities for insert
  to authenticated
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy business_facilities_update_manager
  on public.business_facilities for update
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  )
  with check (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );

create policy business_facilities_delete_manager
  on public.business_facilities for delete
  to authenticated
  using (
    private.is_business_member(business_id, array['owner', 'manager']::public.membership_role[])
  );
