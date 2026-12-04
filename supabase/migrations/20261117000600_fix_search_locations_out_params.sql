-- ============================================================================
-- RADIUS — 20261117000600: qualify ALL bare OUT-parameter references in
--           search_locations
-- ============================================================================
-- Third layer of defect class found on staging after 20261117000500,
-- SQLSTATE 42702: "column reference \"name\" is ambiguous"
-- RETURNS TABLE declares OUT params (id, kind, name, slug, parent_id, path,
-- latitude, longitude, city_name, label, rank) — PL/pgSQL exposes those names
-- in its variable namespace, so ANY unqualified reference clashes.
--
-- Remaining unqualified references, both in the `crumbs` CTE (chain now
-- aliased as `c`):
--   string_agg(name, ... )  → string_agg(c.name, ... )
--   array_agg(name ... )    → array_agg(c.name ... )
--   filter (where kind ...) → filter (where c.kind ...)
--
-- Everything else — signature, return type, SECURITY INVOKER, STABLE
-- volatility, empty search_path, grants — is unchanged; CREATE OR REPLACE
-- preserves the granted EXECUTE for anon/authenticated. No tables, policies,
-- or other functions are touched.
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
  with recursive matches as (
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
      string_agg(c.name, ' · ' order by c.depth desc) as label,
      (array_agg(c.name order by c.depth) filter (where c.kind = 'city'))[1] as city_name
    from chain c
    group by c.root_id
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
