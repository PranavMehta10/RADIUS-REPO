-- ============================================================================
-- RADIUS — 20261122000100: staff view privilege hardening
-- ============================================================================
-- Problem (staging audit):
--   public.staff_bookings and public.staff_booking_status_history are
--   security-barrier views owned by postgres, running with definer semantics.
--   Because every table created in public inherits the default ACL for role
--   postgres ({anon,authenticated,service_role}=arwdDxtm), both views ended up
--   with ALL privileges for anon and authenticated. A view is auto-updatable,
--   so those grants exposed an unintended write path into public.bookings.
--
-- Fix:
--   * anon loses every privilege (the views are staff-only; anonymous clients
--     have no business reading them).
--   * authenticated keeps SELECT only — the masking, column list and
--     business-membership filter inside the view still decide which rows are
--     visible, so authorised staff keep their masked operational surface.
--   * service_role keeps its existing privileges (trusted boundary, unchanged).
--
-- Root cause is the table default ACL for role postgres, which is deliberately
-- left untouched here: changing it would silently strip grants from unrelated
-- future objects. New staff views must repeat this revocation.
--
-- Also removes two inert policies on public.bookings. Table ACLs already grant
-- authenticated SELECT only (no INSERT/UPDATE), and every legitimate write goes
-- through create_reservation / review_reservation / update_reservation_status /
-- cancel_reservation (SECURITY DEFINER). With no INSERT/UPDATE table privilege
-- the two policies can never be satisfied and only widen the surface if the ACL
-- is ever loosened by mistake.
--
-- Depends on: 20261115000400_staff_pii.sql, 20261121000100_reservations.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Staff views: drop the inherited ALL grants, keep masked SELECT
-- ---------------------------------------------------------------------------
-- ALL covers INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER (and
-- MAINTAIN on PostgreSQL 17+), so no verb is left behind regardless of version.
revoke all privileges
  on table public.staff_bookings, public.staff_booking_status_history
  from public, anon, authenticated;

grant select
  on table public.staff_bookings, public.staff_booking_status_history
  to authenticated;

comment on view public.staff_bookings is
  'Venue operations view: no customer_id, contact name/phone, notes, deposits/totals, or payment references. SELECT-only for authenticated; no anon access.';

comment on view public.staff_booking_status_history is
  'Masked transition view: status and time only. No actor, no free text. SELECT-only for authenticated; no anon access.';

-- ---------------------------------------------------------------------------
-- 2. Remove the unreachable, weaker booking write policies
-- ---------------------------------------------------------------------------
-- SELECT policies are intentionally untouched.
drop policy if exists bookings_insert_customer on public.bookings;
drop policy if exists bookings_update_customer_or_manager on public.bookings;

-- ---------------------------------------------------------------------------
-- 3. Self-check: fail the migration if the boundary is not what we claim
-- ---------------------------------------------------------------------------
do $$
declare
  v_view text;
begin
  foreach v_view in array array['staff_bookings', 'staff_booking_status_history'] loop
    if has_table_privilege('anon', format('public.%I', v_view), 'SELECT')
       or has_table_privilege('anon', format('public.%I', v_view), 'INSERT')
       or has_table_privilege('anon', format('public.%I', v_view), 'UPDATE')
       or has_table_privilege('anon', format('public.%I', v_view), 'DELETE') then
      raise exception 'hardening failed: anon still has privileges on %', v_view;
    end if;

    if has_table_privilege('authenticated', format('public.%I', v_view), 'INSERT')
       or has_table_privilege('authenticated', format('public.%I', v_view), 'UPDATE')
       or has_table_privilege('authenticated', format('public.%I', v_view), 'DELETE')
       or has_table_privilege('authenticated', format('public.%I', v_view), 'TRUNCATE')
       or has_table_privilege('authenticated', format('public.%I', v_view), 'REFERENCES')
       or has_table_privilege('authenticated', format('public.%I', v_view), 'TRIGGER') then
      raise exception 'hardening failed: authenticated can still write %', v_view;
    end if;

    if not has_table_privilege('authenticated', format('public.%I', v_view), 'SELECT') then
      raise exception 'hardening failed: authenticated lost SELECT on %', v_view;
    end if;
  end loop;
end;
$$;
