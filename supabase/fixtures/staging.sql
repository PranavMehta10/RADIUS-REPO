-- ============================================================================
-- RADIUS — staging-only fixtures (NOT a migration)
-- ============================================================================
-- Applied deliberately with:
--   npx supabase db query --remote --yes -f supabase/fixtures/staging.sql
-- Never applied to production. Idempotent: every statement has a stable id and
-- `on conflict do nothing`, so re-running adds nothing and changes nothing.
--
-- Why the JWT claim: `private.protect_listing_approval()` forces
-- `status = 'draft'` and `approval_status = 'draft'` on INSERT for every
-- non-service_role caller, and `private.protect_post_write()` forces posts to
-- `pending`. A maintenance session has no JWT, so without this claim the
-- fixtures could never represent an approved, published listing. The claim is
-- transaction-local (`true`) and only exists for this fixture run; it grants
-- nothing beyond letting the two protection triggers accept explicit values.
--
-- Covers the gaps left by the earlier fixture set:
--   * "Sector 8" exists in both Panchkula and Chandigarh, each with an approved
--     video reel, so cross-city mixing can be tested with real rows;
--   * a published-but-unapproved business with an approved video post;
--   * a draft business with an approved video post.
-- ============================================================================

select set_config(
  'request.jwt.claims',
  json_build_object(
    'role', 'service_role',
    'sub', (select id::text from auth.users order by created_at limit 1)
  )::text,
  true
);

-- ---------------------------------------------------------------------------
-- Canonical location: Chandigarh / Sector 8 (mirrors Panchkula / Sector 8)
-- ---------------------------------------------------------------------------
insert into public.locations (kind, name, slug, parent_id, latitude, longitude)
select 'sector', 'Sector 8', 'chandigarh-sector-8', p.id, 30.7515, 76.7935
from public.locations p
where p.slug = 'chandigarh'
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------
-- Businesses
-- ---------------------------------------------------------------------------
insert into public.businesses (
  id, created_by, slug, name, business_type, status, approval_status,
  tagline, description, cuisine, price_level, avg_cost_for_two, currency,
  address_line1, locality, sector, city, state, country,
  latitude, longitude, phone, location_id
)
values
  (
    'a0000000-0000-4000-8000-000000000001',
    (select id from auth.users order by created_at limit 1),
    'fixture-sector-8-diner-chandigarh',
    'Fixture - Sector 8 Diner (Chandigarh)',
    'restaurant',
    'published',
    'approved',
    'Sector 8, Chandigarh',
    'Staging fixture: a published, approved restaurant in Chandigarh Sector 8.',
    'North Indian',
    2,
    1400,
    'INR',
    'SCO 8, Sector 8, Chandigarh',
    'Sector 8',
    'Sector 8',
    'Chandigarh',
    'Chandigarh',
    'India',
    30.7515,
    76.7935,
    '+91 172 000 0008',
    (select id from public.locations where slug = 'chandigarh-sector-8')
  ),
  (
    'a0000000-0000-4000-8000-000000000002',
    (select id from auth.users order by created_at limit 1),
    'fixture-unapproved-kitchen',
    'Fixture - Unapproved Kitchen',
    'restaurant',
    'published',
    'pending',
    'Awaiting platform review',
    'Staging fixture: status published but approval_status pending. Must never appear in the public feed.',
    'Continental',
    2,
    1600,
    'INR',
    'Sector 6, Panchkula',
    'Sector 6',
    'Sector 6',
    'Panchkula',
    'Haryana',
    'India',
    30.6885,
    76.8722,
    '+91 172 000 0009',
    (select id from public.locations where slug = 'panchkula-sector-6')
  ),
  (
    'a0000000-0000-4000-8000-000000000003',
    (select id from auth.users order by created_at limit 1),
    'fixture-private-kitchen',
    'Fixture - Private Kitchen',
    'restaurant',
    'draft',
    'approved',
    'Not published',
    'Staging fixture: approved but still a draft. Must never appear in the public feed.',
    'Italian',
    2,
    1700,
    'INR',
    'Sector 9, Chandigarh',
    'Sector 9',
    'Sector 9',
    'Chandigarh',
    'Chandigarh',
    'India',
    30.7489,
    76.7868,
    '+91 172 000 0010',
    (select id from public.locations where slug = 'chandigarh-sector-9')
  )
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Approved video posts (two visible, two belonging to hidden businesses)
-- ---------------------------------------------------------------------------
insert into public.posts (
  id, business_id, author_id, author_type, kind, caption, tag, music_label,
  status, published_at
)
values
  (
    'a1000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000001',
    (select id from auth.users order by created_at limit 1),
    'business',
    'video',
    'Sector 8, Chandigarh: the lunch thali, filmed on a Tuesday.',
    'Lunch',
    'Original audio',
    'approved',
    now() - interval '2 hours'
  ),
  (
    'a1000000-0000-4000-8000-000000000002',
    'a0000000-0000-4000-8000-000000000002',
    (select id from auth.users order by created_at limit 1),
    'business',
    'video',
    'Unapproved kitchen reel: must stay hidden until review approves it.',
    'Dinner',
    'Original audio',
    'approved',
    now() - interval '3 hours'
  ),
  (
    'a1000000-0000-4000-8000-000000000003',
    (select id from public.businesses where slug = 'fixture-private-kitchen'),
    (select id from auth.users order by created_at limit 1),
    'business',
    'video',
    'Private kitchen reel: must stay hidden while the business is a draft.',
    'Dinner',
    'Original audio',
    'approved',
    now() - interval '4 hours'
  ),
  -- Panchkula Sector 8 already has a venue (The Chaat House) with a photo post;
  -- this adds a video so both Sector 8s have comparable reels.
  (
    'a1000000-0000-4000-8000-000000000004',
    (select id from public.businesses where slug = 'fixture-chaat-house-sector-8'),
    (select id from auth.users order by created_at limit 1),
    'business',
    'video',
    'Sector 8, Panchkula: dahi papdi, assembled to order.',
    'Chaat',
    'Original audio',
    'approved',
    now() - interval '5 hours'
  )
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Video media (paths uploaded to the private post-media bucket)
-- ---------------------------------------------------------------------------
insert into public.post_media (
  id, post_id, media_type, storage_path, mime_type,
  width, height, duration_seconds, position
)
values
  (
    'a2000000-0000-4000-8000-000000000001',
    'a1000000-0000-4000-8000-000000000001',
    'video',
    'fixtures/sector-8-diner-chandigarh/reel.mp4',
    'video/mp4', 360, 640, 10, 0
  ),
  (
    'a2000000-0000-4000-8000-000000000002',
    'a1000000-0000-4000-8000-000000000002',
    'video',
    'fixtures/unapproved-kitchen/reel.mp4',
    'video/mp4', 360, 640, 10, 0
  ),
  (
    'a2000000-0000-4000-8000-000000000003',
    'a1000000-0000-4000-8000-000000000003',
    'video',
    'fixtures/private-kitchen/reel.mp4',
    'video/mp4', 360, 640, 10, 0
  ),
  (
    'a2000000-0000-4000-8000-000000000004',
    'a1000000-0000-4000-8000-000000000004',
    'video',
    'fixtures/chaat-house-sector-8/reel.mp4',
    'video/mp4', 360, 640, 10, 0
  )
on conflict (id) do nothing;

-- ============================================================================
-- Verification:
--   select name, status, approval_status from public.businesses
--     where slug like 'fixture-%' order by name;
--   select status, kind, count(*) from public.posts group by 1,2;
--   select l.path, count(*) filter (where p.kind = 'video') as video_posts
--     from public.businesses b
--     join public.locations l on l.id = b.location_id
--     left join public.posts p on p.business_id = b.id and p.status = 'approved'
--     where b.slug like 'fixture-%' group by 1 order by 1;
-- ============================================================================
