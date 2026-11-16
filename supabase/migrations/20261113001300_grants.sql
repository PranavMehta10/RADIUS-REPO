-- ============================================================================
-- RADIUS — 00013: grants
-- ============================================================================
-- Supabase projects can grant broad table privileges to anon/authenticated by
-- default. RLS still gates every row, but this migration makes the intended
-- surface explicit: anon reads only public content, authenticated users get
-- the DML their policies allow, and service_role keeps full access for trusted
-- server-side work (payments, payouts, moderation, notification delivery).
--
-- Nothing is granted on auth.* or storage.* here. Storage access is governed
-- by Storage bucket policies, documented in supabase/README.md.
-- ============================================================================

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema private to anon, authenticated, service_role;

-- Helper functions are called from RLS policies, so every role that evaluates
-- a policy needs EXECUTE. They are SECURITY DEFINER with search_path = ''.
revoke all on all functions in schema private from public;
grant execute on all functions in schema private to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Reset default table/function grants on the public schema
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on public.public_profiles from anon, authenticated;

-- ---------------------------------------------------------------------------
-- anon: published public content only (RLS narrows each table further)
-- ---------------------------------------------------------------------------
grant select on
  public.categories,
  public.businesses,
  public.business_categories,
  public.business_media,
  public.business_facilities,
  public.menu_sections,
  public.menu_items,
  public.offers,
  public.reviews,
  public.review_media,
  public.review_likes,
  public.posts,
  public.post_media,
  public.post_likes,
  public.creator_profiles,
  public.events,
  public.ticket_types,
  public.creator_campaigns
to anon;

grant select on public.public_profiles to anon, authenticated;

-- ---------------------------------------------------------------------------
-- authenticated: read everything, write what a policy allows
-- ---------------------------------------------------------------------------
grant select on all tables in schema public to authenticated;

grant insert, update on public.profiles to authenticated;

grant insert, update, delete on
  public.businesses,
  public.business_memberships,
  public.creator_profiles
to authenticated;

grant insert, update, delete on
  public.business_categories,
  public.business_media,
  public.business_facilities,
  public.menu_sections,
  public.menu_items,
  public.offers
to authenticated;

grant insert, update on public.offer_redemptions to authenticated;
grant insert, update on public.bookings to authenticated;

grant insert, update, delete on
  public.reviews,
  public.review_media
to authenticated;
grant insert, delete on public.review_likes to authenticated;

grant insert, update, delete on
  public.posts,
  public.post_media
to authenticated;
grant insert, delete on
  public.post_likes,
  public.post_saves
to authenticated;

grant insert, update, delete on
  public.events,
  public.ticket_types
to authenticated;
grant insert, update on public.ticket_orders to authenticated;

grant insert, delete on public.saved_businesses to authenticated;
grant insert, update, delete on public.recently_viewed to authenticated;

grant insert, update, delete on public.creator_campaigns to authenticated;
grant insert, update on public.campaign_applications to authenticated;
grant insert, update, delete on public.campaign_submissions to authenticated;

grant update, delete on public.notifications to authenticated;
grant insert, delete on public.reports to authenticated;
grant insert, delete on public.user_blocks to authenticated;

-- Deliberately no DML grants for authenticated on:
--   categories, booking_status_history, tickets, creator_rewards
-- Those are platform-owned. creator_rewards and tickets are written by
-- service_role, which bypasses RLS.

-- ---------------------------------------------------------------------------
-- service_role: trusted server-side operations
-- ---------------------------------------------------------------------------
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
