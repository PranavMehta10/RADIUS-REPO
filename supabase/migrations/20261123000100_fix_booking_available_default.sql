-- ============================================================================
-- RADIUS — 20261123000100: Fix booking_available default
-- ============================================================================
-- The migration 20261113000200_accounts_permissions.sql set
-- booking_available boolean not null default false, which caused newly
-- created businesses to incorrectly show "Walk-ins only" and not accept
-- reservations. This migration corrects the default to true.
--
-- Note: Editing an applied migration does not retroactively update existing
-- records in the database. This migration both changes the default for new
-- records and updates existing records that have the incorrect default.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Change the column default from false to true for new businesses
-- ---------------------------------------------------------------------------
alter table public.businesses
  alter column booking_available set default true;

-- ---------------------------------------------------------------------------
-- 2. Update existing businesses that have booking_available = false
--    to booking_available = true. The original default of false was
--    incorrect and caused all newly created businesses to incorrectly
--    show "Walk-ins only". The intended default is true, meaning
--    businesses accept reservations by default. Venue owners can
--    explicitly set booking_available = false via the dashboard if they
--    want walk-ins-only mode.
-- ---------------------------------------------------------------------------
update public.businesses
   set booking_available = true
 where booking_available = false;

-- ---------------------------------------------------------------------------
-- 3. Add a comment documenting the change
-- ---------------------------------------------------------------------------
comment on column public.businesses.booking_available is
  'Availability of restaurant reservations. Default true: businesses accept
  reservations by default. Set to false for walk-ins-only mode. Changed from
  false default in migration 20261113000200; this migration corrects the
  default and updates existing records.';