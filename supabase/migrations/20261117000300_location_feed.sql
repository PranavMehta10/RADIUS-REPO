-- ============================================================================
-- RADIUS — 20261117000300: location feed — unified keyset-paginated RPC +
--           location search RPC + feed indexes
-- ============================================================================
-- public.location_feed(p_location_id, p_cursor, p_limit, p_filter)
--   * SECURITY INVOKER + STABLE: runs with the caller's privileges; existing
--     RLS on businesses, posts, reviews, media, likes and public_profiles is
--     the enforcement layer. Nothing here bypasses it.
--   * Location predicate is hierarchical via public.locations.path
--     (exact or descendant of the selected location). No fuzzy matching.
--   * Content predicates mirror existing visibility rules exactly:
--       posts   : status = 'approved' AND kind <> 'event'
--                 AND private.is_business_public(business)
--       reviews : status = 'approved' AND private.is_business_public(business)
--     (event-kind posts out of the reels feed by product decision; media
--      ordering is fully deterministic: position, created_at, id)
--   * Composite keyset cursor: sort_at|content_type|id, compared with a row
--     value against (sort_at DESC, content_type DESC, id DESC). Total,
--     deterministic ordering; no timestamp-only pagination, so equal
--     timestamps across the two content types cannot duplicate or skip rows.
--   * p_limit is clamped to [1, 25]; a malformed cursor raises an error.
--
-- public.search_locations(p_query, p_limit)
--   * SECURITY INVOKER + STABLE. Active rows only. Returns each active match
--     with its full breadcrumb label ("India · Haryana · Panchkula · Sector 16")
--     and the nearest city ancestor (empty for state/country matches).
--
-- Grants are narrow: EXECUTE to anon and authenticated; PUBLIC gets nothing.
-- Works without definer rights; every privilege comes from existing RLS.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Feed indexes (per-business, approved-only — matches both branches)
-- Kept deliberately: the query plan sorts/filters by coalesce(published_at,
-- created_at), a different key than posts_business_feed_idx (created_at), and
-- needs the id DESC tie-breaker for the keyset cursor; the pre-existing
-- posts_feed_idx (created_at) cannot serve it either.
-- ---------------------------------------------------------------------------
create index if not exists posts_location_feed_idx
  on public.posts (business_id, coalesce(published_at, created_at) desc, id desc)
  where status = 'approved';
create index if not exists reviews_location_feed_idx
  on public.reviews (business_id, created_at desc, id desc)
  where status = 'approved';
-- ---------------------------------------------------------------------------
-- public.location_feed
-- ---------------------------------------------------------------------------
create or replace function public.location_feed(
  p_location_id uuid,
  p_cursor text default null,
  p_limit integer default 10,
  p_filter text default 'all'
)
returns table (
  content_type text,
  id uuid,
  sort_at timestamptz,
  created_at timestamptz,
  author_id uuid,
  author_name text,
  author_avatar_path text,
  author_type text,
  is_creator boolean,
  business_id uuid,
  business_name text,
  business_slug text,
  business_cover_path text,
  business_cuisine text,
  business_city text,
  business_locality text,
  business_sector text,
  business_is_verified boolean,
  business_rating_avg numeric,
  business_review_count integer,
  business_booking_available boolean,
  kind text,
  caption text,
  review_rating smallint,
  review_title text,
  review_content text,
  like_count integer,
  comment_count integer,
  media_type text,
  media_path text,
  visit_verified boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_loc_id uuid;
  v_path text;
  v_limit integer;
  v_cur_at timestamptz;
  v_cur_type text;
  v_cur_id uuid;
  v_parts text[];
begin
  v_limit := least(greatest(coalesce(p_limit, 10), 1), 25);

  if p_filter is null or p_filter not in ('all', 'reels', 'reviews') then
    raise exception 'invalid filter % (expected all | reels | reviews)', coalesce(p_filter, 'null');
  end if;

  select l.id, l.path into v_loc_id, v_path
  from public.locations l
  where l.id = p_location_id and l.is_active;

  if not found then
    raise exception 'location not found or inactive';
  end if;

  if p_cursor is not null and btrim(p_cursor) <> '' then
    if char_length(p_cursor) > 96 then
      raise exception 'invalid cursor: too long';
    end if;

    v_parts := string_to_array(btrim(p_cursor), '|');
    if array_length(v_parts, 1) is distinct from 3 then
      raise exception 'invalid cursor: expected sort_at|content_type|id';
    end if;

    begin
      v_cur_at := v_parts[1]::timestamptz;
      v_cur_type := lower(v_parts[2]);
      v_cur_id := v_parts[3]::uuid;
    exception when others then
      raise exception 'invalid cursor: cannot parse components';
    end;

    if v_cur_type not in ('post', 'review') then
      raise exception 'invalid cursor: content type must be post or review';
    end if;

    if v_cur_at > now() + interval '1 day' then
      raise exception 'invalid cursor: position is in the future';
    end if;
  end if;

  return query
  with eligible_business as (
    select b.id as business_id
    from public.businesses b
    where b.location_id = v_loc_id
       or b.location_id in (
         select d.id
         from public.locations d
         where d.is_active
           and d.path like v_path || '/%'
       )
  ),
  posts_sel as (
    select
      'post'::text as content_type,
      p.id,
      coalesce(p.published_at, p.created_at) as sort_at,
      p.created_at,
      p.author_id,
      nullif(coalesce(pp.display_name, pp.username), '') as author_name,
      pp.avatar_path as author_avatar_path,
      p.author_type,
      (cp.user_id is not null) as is_creator,
      b.id as business_id,
      b.name as business_name,
      b.slug as business_slug,
      b.cover_path as business_cover_path,
      b.cuisine as business_cuisine,
      b.city as business_city,
      b.locality as business_locality,
      b.sector as business_sector,
      b.is_verified as business_is_verified,
      b.rating_avg as business_rating_avg,
      b.review_count as business_review_count,
      b.booking_available as business_booking_available,
      p.kind::text as kind,
      p.caption,
      null::smallint as review_rating,
      null::text as review_title,
      null::text as review_content,
      p.like_count,
      p.comment_count,
      (
        select m.media_type::text
        from public.post_media m
        where m.post_id = p.id
        order by m.position asc, m.created_at asc, m.id asc
        limit 1
      ) as media_type,
      (
        select m.storage_path
        from public.post_media m
        where m.post_id = p.id
        order by m.position asc, m.created_at asc, m.id asc
        limit 1
      ) as media_path,
      null::boolean as visit_verified
    from public.posts p
    join public.businesses b on b.id = p.business_id
    join eligible_business eb on eb.business_id = b.id
    left join public.public_profiles pp on pp.id = p.author_id
    left join public.creator_profiles cp
      on cp.user_id = p.author_id and cp.status = 'active'
    where p.status = 'approved'
      and p.kind <> 'event'
      and private.is_business_public(b.id)
      and p_filter in ('all', 'reels')
  ),
  reviews_sel as (
    select
      'review'::text as content_type,
      r.id,
      r.created_at as sort_at,
      r.created_at,
      r.author_id,
      nullif(coalesce(pp.display_name, pp.username), '') as author_name,
      pp.avatar_path as author_avatar_path,
      'customer'::text as author_type,
      (cp.user_id is not null) as is_creator,
      b.id as business_id,
      b.name as business_name,
      b.slug as business_slug,
      b.cover_path as business_cover_path,
      b.cuisine as business_cuisine,
      b.city as business_city,
      b.locality as business_locality,
      b.sector as business_sector,
      b.is_verified as business_is_verified,
      b.rating_avg as business_rating_avg,
      b.review_count as business_review_count,
      b.booking_available as business_booking_available,
      'review'::text as kind,
      null::text as caption,
      r.rating as review_rating,
      r.title as review_title,
      r.content as review_content,
      (select count(*)::integer from public.review_likes rl where rl.review_id = r.id) as like_count,
      0::integer as comment_count,
      (
        select m.media_type::text
        from public.review_media m
        where m.review_id = r.id
        order by m.position asc, m.created_at asc, m.id asc
        limit 1
      ) as media_type,
      (
        select m.storage_path
        from public.review_media m
        where m.review_id = r.id
        order by m.position asc, m.created_at asc, m.id asc
        limit 1
      ) as media_path,
      r.visit_verified
    from public.reviews r
    join public.businesses b on b.id = r.business_id
    join eligible_business eb on eb.business_id = b.id
    left join public.public_profiles pp on pp.id = r.author_id
    left join public.creator_profiles cp
      on cp.user_id = r.author_id and cp.status = 'active'
    where r.status = 'approved'
      and private.is_business_public(b.id)
      and p_filter in ('all', 'reviews')
  ),
  merged as (
    select * from posts_sel
    union all
    select * from reviews_sel
  )
  select *
  from merged m
  where
    v_cur_at is null
    or (m.sort_at, m.content_type, m.id) < (v_cur_at, v_cur_type, v_cur_id)
  order by m.sort_at desc, m.content_type desc, m.id desc
  limit v_limit + 1;
end;
$$;
comment on function public.location_feed(uuid, text, integer, text) is
  'Keyset-paginated union feed for a canonical location and its descendants. Ordering: sort_at DESC, content_type DESC, id DESC. Cursor: sort_at|content_type|id of the last row of the previous page. Returns at most p_limit + 1 rows; a full page signals more results. SECURITY INVOKER: RLS and private.is_business_public apply.';
revoke all on function public.location_feed(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.location_feed(uuid, text, integer, text) to anon, authenticated;
-- ---------------------------------------------------------------------------
-- public.search_locations
-- ---------------------------------------------------------------------------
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
    select * from matches where rank <= v_limit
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
revoke all on function public.search_locations(text, integer) from public, anon, authenticated;
grant execute on function public.search_locations(text, integer) to anon, authenticated;
