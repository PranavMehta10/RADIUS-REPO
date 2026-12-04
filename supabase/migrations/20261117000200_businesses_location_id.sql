-- ============================================================================
-- RADIUS — 20261117000200: businesses.location_id + conservative backfill
-- ============================================================================
-- Adds a nullable canonical-location reference to businesses. The existing
-- textual fields (locality, sector, city, state, postal_code, country) are
-- kept untouched and remain the human-readable address.
--
-- Backfill rules (deliberately strict, nothing is guessed):
--   1. Sector-level mapping: the business's city AND its sector/locality must
--      normalize onto exactly one seeded sector. Anything ambiguous or
--      unrecognized stays NULL.
--   2. City-level fallback: a business whose city normalizes unambiguously to
--      Panchkula / Chandigarh / Mohali is mapped to that city (so it appears
--      in city-wide feeds) even when no sector mapping applies.
--   3. Everything else stays NULL and does NOT appear in Location Surfing.
--
-- Businesses with approval_status = 'approved' AND status = 'published' remain
-- the only publicly visible ones (see private.is_business_public); this
-- migration changes no visibility rules.
-- ============================================================================

alter table public.businesses
  add column if not exists location_id uuid references public.locations (id) on delete set null;
comment on column public.businesses.location_id is
  'Canonical place hierarchy reference (public.locations). NULL means "not mapped" — the business is excluded from Location Surfing. Textual address fields remain the display address.';
create index if not exists businesses_location_id_idx
  on public.businesses (location_id)
  where location_id is not null;
create index if not exists businesses_location_public_idx
  on public.businesses (location_id)
  where location_id is not null
    and status = 'published'
    and approval_status = 'approved';
-- ---------------------------------------------------------------------------
-- 1) Sector-level backfill.
--    Normalization: lowercase, non-alphanumerics become spaces, the common
--    sector marker words ('sector', 'sect', 'sec', 'sct', 's') are dropped,
--    the remainder must reduce to exactly the sector number (e.g. '16').
--    The seeded sector slug convention ('<city>-sector-<number>') makes each
--    match resolve to exactly one row.
-- ---------------------------------------------------------------------------
with base as (
  select
    b.id,
    trim(regexp_replace(lower(b.city), '\s+', ' ', 'g'))                     as city_n,
    trim(regexp_replace(
      lower(coalesce(nullif(b.sector, ''), nullif(b.locality, ''), '')),
      '[^a-z0-9]+', ' ', 'g'))                                               as sector_n
  from public.businesses b
  where b.location_id is null
),
tokens as (
  select
    id,
    city_n,
    (
      select string_agg(t, ' ')
      from unnest(string_to_array(sector_n, ' ')) as t
      where t not in ('sector', 'sect', 'sec', 'sct', 's')
        and t <> ''
    ) as num
  from base
),
city_map as (
  select id, slug
  from public.locations
  where slug in ('panchkula', 'chandigarh', 'mohali')
),
matched as (
  select
    t.id as business_id,
    l.id as location_id
  from tokens t
  join city_map c
    on c.slug = case
      when t.city_n in ('panchkula') then 'panchkula'
      when t.city_n in ('chandigarh', 'chandigarh city', 'chd') then 'chandigarh'
      when t.city_n in ('mohali', 'sas nagar', 'sas nagar mohali', 'sahibzada ajit singh nagar', 'sasa nagar')
        then 'mohali'
      else null
    end
  join public.locations l
    on l.parent_id = c.id
   and l.kind = 'sector'
   and l.slug = c.slug || '-sector-' || t.num
  where t.num is not null
    and t.num ~ '^[0-9]+[a-z]?$'   -- e.g. '16', '70', '16a'
)
update public.businesses b
set location_id = m.location_id
from matched m
where b.id = m.business_id
  and b.location_id is null;
-- ---------------------------------------------------------------------------
-- 2) City-level fallback for businesses with no sector mapping. A business
--    whose city normalizes to exactly one seeded city is mapped to that city,
--    which also includes its sectors in the feed. State-level and
--    India-level locations are never assigned here.
-- ---------------------------------------------------------------------------
update public.businesses b
set location_id = (
  select l.id
  from public.locations l
  where l.slug = case
    when trim(regexp_replace(lower(b.city), '\s+', ' ', 'g')) in ('panchkula') then 'panchkula'
    when trim(regexp_replace(lower(b.city), '\s+', ' ', 'g')) in ('chandigarh', 'chandigarh city', 'chd') then 'chandigarh'
    when trim(regexp_replace(lower(b.city), '\s+', ' ', 'g')) in ('mohali', 'sas nagar', 'sas nagar mohali', 'sahibzada ajit singh nagar', 'sasa nagar') then 'mohali'
    else null
  end
)
where b.location_id is null
  and exists (
    select 1
    from public.locations l
    where l.slug = case
      when trim(regexp_replace(lower(b.city), '\s+', ' ', 'g')) in ('panchkula') then 'panchkula'
      when trim(regexp_replace(lower(b.city), '\s+', ' ', 'g')) in ('chandigarh', 'chandigarh city', 'chd') then 'chandigarh'
      when trim(regexp_replace(lower(b.city), '\s+', ' ', 'g')) in ('mohali', 'sas nagar', 'sas nagar mohali', 'sahibzada ajit singh nagar', 'sasa nagar') then 'mohali'
      else null
    end
  );
-- ============================================================================
-- Verification (run manually after deploy, not part of the migration):
--   -- mapped by depth
--   select l.kind, count(*) from public.businesses b
--     join public.locations l on l.id = b.location_id
--     group by l.kind order by 1;
--   -- unmapped (excluded from Location Surfing)
--   select count(*) from public.businesses where location_id is null;
--   -- spot check: nothing mapped to a location outside the seeded footprint
--   select distinct l.slug from public.businesses b
--     join public.locations l on l.id = b.location_id;
-- ============================================================================;
