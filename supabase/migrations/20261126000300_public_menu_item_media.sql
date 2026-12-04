-- ============================================================================
-- RADIUS — 20261126000300: dish photos are readable with their public listing
-- ============================================================================
-- The business-media read policy only recognised `cover_path`, `logo_path` and
-- `business_media` rows. A menu item photo was therefore uploadable (and
-- visible to its owner through a signed URL) but never readable by a guest, so
-- the public menu showed the dish without its picture.
--
-- Dish photos now follow the same visibility rules as the rest of the listing:
-- the section is active, the dish is available, and the business is published
-- and approved. Nothing else about the bucket changes — it stays private and
-- every read still needs a signed URL.
-- ============================================================================

drop policy if exists "business media readable for public businesses" on storage.objects;
create policy "business media readable for public businesses"
  on storage.objects for select
  to anon, authenticated
  using (
    bucket_id = 'business-media'
    and (
      exists (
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
      or exists (
        select 1
        from public.menu_items mi
        join public.menu_sections ms on ms.id = mi.section_id
        join public.businesses mb on mb.id = mi.business_id
        where mi.image_path = storage.objects.name
          and mi.is_available = true
          and ms.is_active = true
          and mb.status = 'published'
          and mb.approval_status = 'approved'
      )
    )
  );

comment on policy "business media readable for public businesses" on storage.objects is
  'Public reads of business-media: published cover/logo/gallery media and available dish photos of published, approved listings.';

-- Verification (manual, after deploy):
--   select policyname from pg_policies
--     where schemaname = 'storage' and tablename = 'objects'
--       and policyname = 'business media readable for public businesses';
