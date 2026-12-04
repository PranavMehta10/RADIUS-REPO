-- ============================================================================
-- RADIUS — 20261117000100: public.locations — canonical place hierarchy
-- ============================================================================
-- Country > State (incl. Union Territory) > City > Locality/Sector.
-- The hierarchy is enforced by trigger: every non-root row must have a parent
-- of the exact kind above it, and `path` is a materialized slug chain
-- (e.g. 'india/haryana/panchkula/sector-16-panchkula') maintained by trigger,
-- so descendant filtering never depends on fuzzy text matching.
--
-- Read access: active rows only, for anon and authenticated.
-- Writes: server-side only (migrations and service role). No client-side
-- insert/update/delete policy exists, and none is added here.
-- ============================================================================

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  name text not null,
  slug text not null,
  parent_id uuid references public.locations (id) on delete restrict,
  path text not null,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint locations_kind check (
    kind in ('country', 'state', 'city', 'locality', 'sector')
  ),
  constraint locations_name_length check (char_length(name) between 1 and 120),
  constraint locations_slug_format check (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 1 and 80
  ),
  constraint locations_path_format check (
    path ~ '^[a-z0-9]+(?:-[a-z0-9]+)*(/[a-z0-9]+(?:-[a-z0-9]+)*)*$'
    and char_length(path) between 1 and 300
  ),
  constraint locations_path_unique unique (path),
  constraint locations_slug_unique unique (slug),
  constraint locations_coordinates_pair check ((latitude is null) = (longitude is null)),
  constraint locations_latitude_range check (latitude is null or latitude between -90 and 90),
  constraint locations_longitude_range check (longitude is null or longitude between -180 and 180)
);
comment on table public.locations is
  'Canonical place hierarchy for RADIUS discovery (country > state/UT > city > locality/sector). Curated platform data; read-only for app clients. Selection does not imply write access to anything.';
comment on column public.locations.path is
  'Materialized slug chain from the root, maintained by private.set_location_path(). Descendant checks use "path like parent.path || ''/%''" — never locality-name matching.';
create index locations_parent_kind_name_idx
  on public.locations (parent_id, kind, lower(name))
  where is_active;
create index locations_kind_name_idx
  on public.locations (kind, lower(name))
  where is_active;
create index locations_path_prefix_idx
  on public.locations (path text_pattern_ops)
  where is_active;
create index locations_active_parent_name_idx
  on public.locations (parent_id, lower(name))
  where is_active;
-- ---------------------------------------------------------------------------
-- Hierarchy enforcement + materialized path
-- ---------------------------------------------------------------------------
create or replace function private.enforce_location_hierarchy()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.kind = 'country' then
    if new.parent_id is not null then
      raise exception 'a country has no parent location';
    end if;
    return new;
  end if;

  if new.parent_id is null then
    raise exception '% locations require a parent', new.kind;
  end if;

  if tg_op = 'UPDATE' and new.parent_id = new.id then
    raise exception 'a location cannot be its own parent';
  end if;

  perform 1
  from public.locations p
  where p.id = new.parent_id
    and (
      (new.kind = 'state' and p.kind = 'country')
      or (new.kind = 'city' and p.kind = 'state')
      or (new.kind in ('locality', 'sector') and p.kind = 'city')
    );

  if not found then
    raise exception
      'invalid parent: a % must be nested directly under a %',
      new.kind,
      case new.kind
        when 'state' then 'country'
        when 'city' then 'state (or union territory)'
        else 'city'
      end;
  end if;

  return new;
end;
$$;
create or replace function private.set_location_path()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  parent_path text;
begin
  if new.parent_id is null then
    new.path := new.slug;
  else
    select p.path into parent_path
    from public.locations p
    where p.id = new.parent_id;

    if parent_path is null then
      raise exception 'parent location not found';
    end if;

    new.path := parent_path || '/' || new.slug;
  end if;

  -- Cascade slug/parent changes to descendants so paths stay consistent.
  if tg_op = 'UPDATE' and old.path is distinct from new.path then
    update public.locations child
    set path = new.path || substring(child.path from char_length(old.path) + 1)
    where child.path like old.path || '/%'
      and child.id <> new.id;
  end if;

  return new;
end;
$$;
create trigger locations_a_hierarchy
  before insert or update on public.locations
  for each row execute function private.enforce_location_hierarchy();
create trigger locations_b_path
  before insert or update of slug, parent_id on public.locations
  for each row execute function private.set_location_path();
-- ---------------------------------------------------------------------------
-- Row level security: active rows are world-readable, writes are server-side
-- ---------------------------------------------------------------------------
alter table public.locations enable row level security;
create policy locations_select_active
  on public.locations for select
  to anon, authenticated
  using (is_active = true);
revoke all on public.locations from public, anon, authenticated;
grant select on public.locations to anon, authenticated;
-- ============================================================================
-- Seed — initial RADIUS footprint. Idempotent: re-running inserts nothing.
-- Slugs are globally unique; sectors are prefixed with their city to stay
-- unique across the country (Sector 16 exists in more than one Indian city).
-- ============================================================================

insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
values
  ('country', 'India', 'india', null, 20.5937, 78.9629)
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'state', 'Haryana', 'in-haryana', p.id, 29.0588, 76.0856
from public.locations p where p.slug = 'india'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'state', 'Punjab', 'in-punjab', p.id, 31.1471, 75.3412
from public.locations p where p.slug = 'india'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'state', 'Chandigarh', 'in-chandigarh', p.id, 30.7333, 76.7794
from public.locations p where p.slug = 'india'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'city', 'Panchkula', 'panchkula', p.id, 30.6942, 76.8606
from public.locations p where p.slug = 'in-haryana'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'city', 'Chandigarh', 'chandigarh', p.id, 30.7333, 76.7794
from public.locations p where p.slug = 'in-chandigarh'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'city', 'Mohali', 'mohali', p.id, 30.7046, 76.7179
from public.locations p where p.slug = 'in-punjab'
on conflict (slug) do nothing;
-- Panchkula sectors
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 5', 'panchkula-sector-5', p.id, 30.6831, 76.8548
from public.locations p where p.slug = 'panchkula'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 6', 'panchkula-sector-6', p.id, 30.6885, 76.8722
from public.locations p where p.slug = 'panchkula'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 8', 'panchkula-sector-8', p.id, 30.6919, 76.8654
from public.locations p where p.slug = 'panchkula'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 16', 'panchkula-sector-16', p.id, 30.6942, 76.8606
from public.locations p where p.slug = 'panchkula'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 20', 'panchkula-sector-20', p.id, 30.6637, 76.8491
from public.locations p where p.slug = 'panchkula'
on conflict (slug) do nothing;
-- Chandigarh sectors
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 9', 'chandigarh-sector-9', p.id, 30.7489, 76.7868
from public.locations p where p.slug = 'chandigarh'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 17', 'chandigarh-sector-17', p.id, 30.7416, 76.7828
from public.locations p where p.slug = 'chandigarh'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 26', 'chandigarh-sector-26', p.id, 30.7291, 76.7955
from public.locations p where p.slug = 'chandigarh'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 34', 'chandigarh-sector-34', p.id, 30.7206, 76.7700
from public.locations p where p.slug = 'chandigarh'
on conflict (slug) do nothing;
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 35', 'chandigarh-sector-35', p.id, 30.7202, 76.7660
from public.locations p where p.slug = 'chandigarh'
on conflict (slug) do nothing;
-- Mohali sectors
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 70', 'mohali-sector-70', p.id, 30.7067, 76.7047
from public.locations p where p.slug = 'mohali'
on conflict (slug) do nothing;
-- ============================================================================
-- Verification (run manually after deploy, not part of the migration):
--   select kind, count(*) from public.locations group by kind order by 1;
--   select path from public.locations order by path;
--   select slug from public.locations group by slug having count(*) > 1;  -- must return 0 rows
-- ============================================================================;
