-- ============================================================================
-- RADIUS — 20261119000200: restaurant onboarding + platform-admin review
-- ============================================================================
-- The schema already models everything a listing needs, but two holes blocked a
-- real onboarding flow:
--
--   1. A draft business and its first owner membership were two client writes.
--      If the second failed, the creator owned a business they could not edit
--      (the update policy needs a membership) nor delete. `create_business_draft`
--      performs both inserts atomically, derives city/sector from the canonical
--      `locations` tree and refuses duplicate or invalid registrations.
--
--   2. Platform administrators had no way to read a listing that is still a
--      draft/pending row: `businesses_select_public_or_member` only exposes
--      published businesses, the creator and team members. Approving a listing
--      therefore required looking at it through the service role. Two read-only
--      policies now let an active platform admin see exactly the listings and
--      business media they are asked to review — nothing else, and no writes.
--
-- Approval itself keeps using the existing, already-audited functions
-- `public.submit_listing()` and `public.admin_review_listing()`; this migration
-- does not duplicate or loosen them.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Public, callable admin predicate (private.* is not exposed over PostgREST)
-- ---------------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_platform_admin();
$$;

comment on function public.is_platform_admin() is
  'True when the caller is an active platform administrator. Read-only; used by the app to show the review queue.';

revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Atomic draft creation: business + first owner membership
-- ---------------------------------------------------------------------------
create or replace function public.create_business_draft(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_name       text := btrim(coalesce(payload ->> 'name', ''));
  v_tagline    text := nullif(btrim(coalesce(payload ->> 'tagline', '')), '');
  v_description text := nullif(btrim(coalesce(payload ->> 'description', '')), '');
  v_cuisine    text := nullif(btrim(coalesce(payload ->> 'cuisine', '')), '');
  v_phone      text := nullif(btrim(coalesce(payload ->> 'phone', '')), '');
  v_instagram  text := nullif(btrim(coalesce(payload ->> 'instagram', '')), '');
  v_website    text := nullif(btrim(coalesce(payload ->> 'website', '')), '');
  v_addr1      text := nullif(btrim(coalesce(payload ->> 'address_line1', '')), '');
  v_addr2      text := nullif(btrim(coalesce(payload ->> 'address_line2', '')), '');
  v_type       public.business_type := coalesce(
                   nullif(payload ->> 'business_type', '')::public.business_type,
                   'restaurant');
  v_location   uuid := nullif(payload ->> 'location_id', '')::uuid;
  v_category   uuid := nullif(payload ->> 'category_id', '')::uuid;
  v_cost       numeric := nullif(payload ->> 'avg_cost_for_two', '')::numeric;
  v_price      smallint := nullif(payload ->> 'price_level', '')::smallint;
  v_hours      jsonb := coalesce(payload -> 'hours', '[]'::jsonb);
  v_loc_kind   text;
  v_loc_name   text;
  v_loc_parent uuid;
  v_city       text;
  v_sector     text;
  v_slug       text;
  v_id         uuid;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'business name must be between 2 and 120 characters';
  end if;

  if v_tagline is not null and char_length(v_tagline) > 140 then
    raise exception 'tagline is limited to 140 characters';
  end if;

  if v_description is not null and char_length(v_description) > 4000 then
    raise exception 'description is limited to 4000 characters';
  end if;

  if v_cuisine is not null and char_length(v_cuisine) > 80 then
    raise exception 'cuisine is limited to 80 characters';
  end if;

  if v_phone is not null and char_length(v_phone) > 32 then
    raise exception 'phone number is too long';
  end if;

  if v_addr1 is not null and char_length(v_addr1) > 200 then
    raise exception 'address is limited to 200 characters';
  end if;

  if v_cost is not null and (v_cost < 0 or v_cost > 1000000) then
    raise exception 'average cost for two is out of range';
  end if;

  if v_price is not null and (v_price < 1 or v_price > 4) then
    raise exception 'price level must be between 1 and 4';
  end if;

  if v_hours is not null and jsonb_typeof(v_hours) <> 'array' then
    raise exception 'opening hours must be a list';
  end if;

  -- Canonical location: the caller picks a city or a sector. The city and
  -- sector columns are derived here so they can never disagree with the tree.
  if v_location is null then
    raise exception 'choose a city or sector for this business';
  end if;

  select l.kind, l.name, l.parent_id
    into v_loc_kind, v_loc_name, v_loc_parent
  from public.locations l
  where l.id = v_location and l.is_active = true;

  if v_loc_kind is null then
    raise exception 'that location is not available';
  end if;

  if v_loc_kind = 'sector' then
    v_sector := v_loc_name;
    select c.name into v_city
    from public.locations c
    where c.id = v_loc_parent and c.kind = 'city' and c.is_active = true;
  elsif v_loc_kind = 'city' then
    v_city := v_loc_name;
  else
    raise exception 'choose a city or sector, not a %', v_loc_kind;
  end if;

  if v_city is null then
    raise exception 'that location has no parent city';
  end if;

  if v_category is not null and not exists (
    select 1 from public.categories c where c.id = v_category and c.is_active = true
  ) then
    raise exception 'that category is not available';
  end if;

  -- Duplicate prevention: one live listing per name per creator. A rejected
  -- listing may be re-registered.
  if exists (
    select 1
    from public.businesses b
    where b.created_by = v_uid
      and lower(b.name) = lower(v_name)
      and b.approval_status <> 'rejected'
  ) then
    raise exception 'you already have a listing named %', v_name
      using errcode = '23505';
  end if;

  v_slug := left(trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')), 48);
  if v_slug is null or v_slug = '' then
    v_slug := 'business';
  end if;
  if exists (select 1 from public.businesses b where b.slug = v_slug) then
    v_slug := v_slug || '-' || substr(replace(v_uid::text, '-', ''), 1, 6);
  end if;
  if exists (select 1 from public.businesses b where b.slug = v_slug) then
    v_slug := v_slug || '-' || floor(random() * 900 + 100)::int;
  end if;

  insert into public.businesses (
    created_by, slug, name, business_type, status, tagline, description, cuisine,
    price_level, avg_cost_for_two, phone, website, instagram,
    address_line1, address_line2, locality, sector, city, state, country,
    timezone, hours, vibes, cover_path, logo_path,
    is_verified, rating_avg, review_count, booking_available,
    approval_status, location_id
  )
  values (
    v_uid, v_slug, v_name, v_type, 'draft', v_tagline, v_description, v_cuisine,
    v_price, v_cost, v_phone, v_website, v_instagram,
    v_addr1, v_addr2, null, v_sector, v_city, null, 'India',
    'Asia/Kolkata', v_hours, '{}', null, null,
    false, 0, 0, false,
    'draft', v_location
  )
  returning id into v_id;

  -- First owner. The membership policy also allows this bootstrap, but doing it
  -- in the same transaction guarantees a draft is never orphaned.
  insert into public.business_memberships (business_id, user_id, role, status)
  values (v_id, v_uid, 'owner', 'active');

  if v_category is not null then
    insert into public.business_categories (business_id, category_id, is_primary)
    values (v_id, v_category, true);
  end if;

  return v_id;
end;
$$;

comment on function public.create_business_draft(jsonb) is
  'Creates a draft business and its first owner membership atomically for the caller. Drafts are invisible until an admin approves the submitted listing.';

revoke all on function public.create_business_draft(jsonb) from public, anon;
grant execute on function public.create_business_draft(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Platform admins can read what they review (read-only, no new writes)
-- ---------------------------------------------------------------------------
drop policy if exists businesses_select_platform_admin on public.businesses;
create policy businesses_select_platform_admin
  on public.businesses for select
  to authenticated
  using (private.is_platform_admin());

drop policy if exists business_media_select_platform_admin on public.business_media;
create policy business_media_select_platform_admin
  on public.business_media for select
  to authenticated
  using (private.is_platform_admin());

drop policy if exists "business media readable by platform admins" on storage.objects;
create policy "business media readable by platform admins"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'business-media'
    and private.is_platform_admin()
  );
