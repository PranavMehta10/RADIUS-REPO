-- ============================================================================
-- RADIUS — 20261119000100: private media buckets + storage policies
-- ============================================================================
-- The schema stores Storage paths only. Until now no bucket existed, so every
-- `post_media.storage_path` pointed at nothing and the Feed had no playable
-- media.
--
-- Access model (deliberate, not "public to simplify playback"):
--   * `post-media`     PRIVATE. A signed URL is required to read an object.
--   * `business-media` PRIVATE. Same rule for covers, logos and galleries.
--
-- Reading is granted object-by-object from the database, never by bucket
-- publicity:
--   * a post-media object is readable only when a `post_media` row points at
--     it AND the parent post is approved, published and belongs to a business
--     that `private.is_business_public()` accepts;
--   * a business-media object is readable only when a public business
--     references it (`cover_path`, `logo_path` or a `business_media` row).
-- Uploads stay inside the caller's own folder:
--   * post media: `<auth.uid()>/<post_id>/...` (see supabase/README.md);
--   * business media: `<business_id>/...` for active owners/managers only.
--
-- Because both buckets are private, the client must call createSignedUrl /
-- createSignedUrls. A public object URL returns 400 for these buckets.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'post-media',
    'post-media',
    false,
    52428800,
    array['video/mp4', 'video/quicktime', 'video/webm', 'image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'business-media',
    'business-media',
    false,
    52428800,
    array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']
  )
on conflict (id) do update set public = false;

-- Supabase already enables RLS on storage.objects on every project; the
-- bucket rows and the policies below are all this migration needs to add.
-- (ALTER TABLE storage.objects is owned by supabase_storage_admin and is not
-- executable from a project migration, so it is deliberately not restated.)

-- ---------------------------------------------------------------------------
-- post-media: read only approved, published, public feed media
-- ---------------------------------------------------------------------------
drop policy if exists "post media readable for public posts" on storage.objects;
create policy "post media readable for public posts"
  on storage.objects for select
  to anon, authenticated
  using (
    bucket_id = 'post-media'
    and exists (
      select 1
      from public.post_media m
      join public.posts p on p.id = m.post_id
      where m.storage_path = storage.objects.name
        and p.status = 'approved'
        and p.kind <> 'event'
        and p.business_id is not null
        and (p.published_at is null or p.published_at <= now())
        and private.is_business_public(p.business_id)
    )
  );

drop policy if exists "post media author writes own folder" on storage.objects;
create policy "post media author writes own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "post media author updates own folder" on storage.objects;
create policy "post media author updates own folder"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "post media author deletes own folder" on storage.objects;
create policy "post media author deletes own folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ---------------------------------------------------------------------------
-- business-media: read only media referenced by a public business
-- ---------------------------------------------------------------------------
drop policy if exists "business media readable for public businesses" on storage.objects;
create policy "business media readable for public businesses"
  on storage.objects for select
  to anon, authenticated
  using (
    bucket_id = 'business-media'
    and exists (
      select 1
      from public.businesses b
      where b.status = 'published'
        and b.approval_status = 'approved'
        and (
          b.cover_path = storage.objects.name
          or b.logo_path = storage.objects.name
          or exists (
            select 1
            from public.business_media bm
            where bm.business_id = b.id
              and bm.storage_path = storage.objects.name
          )
        )
    )
  );

drop policy if exists "business media manager writes business folder" on storage.objects;
create policy "business media manager writes business folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'business-media'
    and private.is_business_member(
      case
        when (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
          then ((storage.foldername(name))[1])::uuid
      end,
      array['owner', 'manager']::public.membership_role[]
    )
  );

drop policy if exists "business media manager updates business folder" on storage.objects;
create policy "business media manager updates business folder"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'business-media'
    and private.is_business_member(
      case
        when (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
          then ((storage.foldername(name))[1])::uuid
      end,
      array['owner', 'manager']::public.membership_role[]
    )
  )
  with check (
    bucket_id = 'business-media'
    and private.is_business_member(
      case
        when (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
          then ((storage.foldername(name))[1])::uuid
      end,
      array['owner', 'manager']::public.membership_role[]
    )
  );

drop policy if exists "business media manager deletes business folder" on storage.objects;
create policy "business media manager deletes business folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'business-media'
    and private.is_business_member(
      case
        when (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
          then ((storage.foldername(name))[1])::uuid
      end,
      array['owner', 'manager']::public.membership_role[]
    )
  );

-- ============================================================================
-- Verification (run manually after deploy, not part of the migration):
--   select id, public from storage.buckets;                 -- both public = false
--   select policyname, cmd, roles from pg_policies
--     where schemaname = 'storage' and tablename = 'objects'
--     order by policyname;
-- ============================================================================
