-- ============================================================================
-- RADIUS — 15000700: grant hardening (least privilege)
-- ============================================================================
-- Revokes the over-broad 00013 function grants and re-grants only what each
-- role requires. Runs LAST; every function created by earlier migrations must
-- be either allow-listed here or explicitly denied.
-- Depends on: 20261113001300_grants.sql + this migration series
-- ============================================================================

-- ============================================================================
-- 1. Full default-deny reset on functions (both schemas)
-- ============================================================================
revoke execute on all functions in schema public  from public, anon, authenticated, service_role;
revoke execute on all functions in schema private from public, anon, authenticated, service_role;

-- ============================================================================
-- 2. Explicit allow-list
-- ============================================================================

-- ---- PUBLIC schema --------------------------------------------------------
-- Client-facing RPCs (server-verified internally). Granted to authenticated
-- because clients call them with user JWTs; granted to service_role because
-- the admin console calls them with the service key. service_role does NOT
-- need anything else in public.
grant execute on function public.submit_listing(text, uuid)                             to authenticated, service_role;
grant execute on function public.admin_review_listing(text, uuid, public.content_status, text)
                                                                                    to authenticated, service_role;
grant execute on function public.staff_consume_ticket(text)                             to authenticated, service_role;
grant execute on function public.staff_redeem_offer(text)                               to authenticated, service_role;

-- ---- PRIVATE schema -------------------------------------------------------
-- RLS policy helpers — required wherever a policy evaluates these expressions.
-- service_role bypasses RLS and therefore needs none of these.
grant execute on function private.is_business_member(uuid, public.membership_role[])    to anon, authenticated;
grant execute on function private.business_has_members(uuid)                            to anon, authenticated;
grant execute on function private.is_business_public(uuid)                              to anon, authenticated;
grant execute on function private.is_menu_section_public(uuid)                          to anon, authenticated;
grant execute on function private.is_event_public(uuid)                                 to anon, authenticated;
grant execute on function private.is_campaign_open(uuid)                                to anon, authenticated;
grant execute on function private.is_campaign_participant(uuid)                         to anon, authenticated;
grant execute on function private.can_view_booking(uuid)                                to anon, authenticated;
grant execute on function private.can_view_review(uuid)                                 to anon, authenticated;
grant execute on function private.can_view_post(uuid)                                   to anon, authenticated;

-- Internal-but-not-RLS: required by definer RPCs (executes as owner, not
-- caller — caller only needs the RPC grant; listed for auditability).
-- is_platform_admin is invoked by admin_review_listing (definer). Granting to
-- authenticated lets an admin verify their own allow-list membership from a
-- plain session if ever needed; no production code path depends on this.
grant execute on function private.is_platform_admin()                                   to authenticated;

-- Deliberately NOT granted to anyone below service_role:
--   mark_trusted_write, is_trusted_write, attribution_consent,
--   set_author_attribution_on_insert, restrict_author_snapshot_change,
--   sync_author_attribution, protect_approval_events_write,
--   protect_approval_events_write, protect_profile_write,
--   protect_listing_approval, protect_review_write, protect_post_write,
--   protect_booking_write, protect_offer_write, protect_offer_redemption,
--   protect_ticket_type_write, protect_ticket_order_write,
--   invalidate_tickets_on_order_end, enforce_offer_redemption,
--   refresh_business_rating, refresh_post_like_count,
--   enforce_membership_write, protect_business_write,
--   protect_creator_profile_write, protect_campaign_*, enforce_reward_budget,
--   protect_notification_write, protect_report_write, protect_user_block_write,
--   protect_recently_viewed_write, set_updated_at, is_trusted_write(), etc.
--
-- service_role intentionally receives NO functions in private. It bypasses RLS
-- and performs direct table writes (trusted boundary). Trigger bodies run as
-- their owner; no caller needs EXECUTE on a trigger function.

-- ============================================================================
-- 3. PUBLIC-schema table/sequence inheritance hygiene
-- ============================================================================
revoke all on all tables    in schema public from public;
revoke all on all sequences in schema public from public;

-- ============================================================================
-- 4. Default privileges — only inside the migration execution context
-- ============================================================================
-- Uses current_user, which is guaranteed to exist (it is the role running
-- this migration). Applies to FUTURE objects only; existing objects are
-- handled by the explicit grants above.
alter default privileges for role current_user in schema public
  revoke execute on functions from public, anon, authenticated;

alter default privileges for role current_user in schema private
  revoke execute on functions from public, anon, authenticated;

alter default privileges for role current_user in schema public
  revoke all on tables from public;

alter default privileges for role current_user in schema public
  revoke all on sequences from public;
