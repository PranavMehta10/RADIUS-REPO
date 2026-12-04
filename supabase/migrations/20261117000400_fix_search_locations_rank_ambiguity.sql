-- ============================================================================
-- RADIUS — 20261117000400: fix ambiguous column reference in search_locations
-- ============================================================================
-- Defect (verified on staging, SQLSTATE 42702):
--   "column reference \"rank\" is ambiguous"
-- RETURNS TABLE declares an OUT parameter `rank` (a PL/pgSQL variable) which
-- collides with the unqualified CTE column reference in
--   ranked as (select * from matches where <rank> <= v_limit)   [pre-fix: bare rank]
-- Fix (single functional change): qualify the CTE reference as matches.rank.
--
-- The function signature, return type, SECURITY INVOKER behaviour, STABLE
-- volatility, empty search_path and existing grants are unchanged;
-- CREATE OR REPLACE preserves the existing EXECUTE privileges for
-- anon/authenticated (set earlier by 20261117000300_location_feed.sql).
-- No tables, policies, or other functions are touched.
-- ============================================================================

create or replace function public.search_locations(
  p_query text,
  p_limit integer default 20
)
returns table (
  id uuid,
  kind text,
  name text,
  slug text,
  parent_id uuid,
  path text,
  latitude numeric,
  longitude numeric,
  city_name text,
  label text,
  rank int
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_q text;
  v_like text;
  v_limit integer;
begin
  v_q := btrim(lower(coalesce(p_query, '')));
  v_limit := least(greatest(coalesce(p_limit, 20), 1), 25);

  if char_length(v_q) < 2 then
    return;
  end if;

  v_q := left(v_q, 80);
  v_like := '%' ||
    replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') ||
    '%';

  return query
  with matches as (
    select
      l.id, l.kind, l.name, l.slug, l.parent_id, l.path, l.latitude, l.longitude,
      row_number() over (
        order by
          (lower(l.name) = v_q) desc,
          case l.kind
            when 'country' then 0 when 'state' then 1 when 'city' then 2 else 3
          end,
          lower(l.name), l.id
      )::int as rank
    from public.locations l
    where l.is_active
      and (lower(l.name) like v_like escape '\' or l.slug like v_like escape '\')
  ),
  ranked as (
    select * from matches where matches.rank <= v_limit
  ),
  chain as (
    select r.id as root_id, l.id, l.kind, l.name, l.parent_id, 1 as depth
    from ranked r
    join public.locations l on l.id = r.id
    union all
    select c.root_id, p.id, p.kind, p.name, p.parent_id, c.depth + 1
    from chain c
    join public.locations p on p.id = c.parent_id
  ),
  crumbs as (
    select
      root_id,
      string_agg(name, ' · ' order by depth desc) as label,
      (array_agg(name order by depth) filter (where kind = 'city'))[1] as city_name
    from chain
    group by root_id
  )
  select
    r.id, r.kind, r.name, r.slug, r.parent_id, r.path, r.latitude, r.longitude,
    coalesce(c.city_name, '') as city_name,
    coalesce(c.label, r.name) as label,
    r.rank
  from ranked r
  left join crumbs c on c.root_id = r.id
  order by r.rank;
end;
$$;
comment on function public.search_locations(text, integer) is
  'Active-location search for the picker. Returns matches with a breadcrumb label and nearest city ancestor. SECURITY INVOKER; active rows only; % and _ escaped; limit clamped to [1, 25].';
