-- ============================================================================
-- RADIUS — 20261122000200: remaining staff views + default privilege hardening
-- ============================================================================
-- Completes the staff-view boundary started in 20261122000100:
--   * public.staff_ticket_orders
--   * public.staff_tickets
--   * public.staff_offer_redemptions
-- all inherited `arwdDxtm` for anon/authenticated from the table default ACL
-- for role postgres. They are auto-updatable-ish operations surfaces, so those
-- grants were unintended write paths into ticket_orders / tickets /
-- offer_redemptions.
--
-- Same treatment as the booking views: drop every anon/PUBLIC privilege, keep
-- SELECT for authenticated (masking and business-membership filtering stay in
-- the view bodies, untouched), leave service_role alone.
--
-- Root cause: every table/view created in public by role postgres receives
-- arwdDxtm for anon, authenticated and service_role from pg_default_acl. This
-- migration revokes that default for NEW objects going forward. Existing
-- objects keep their current ACLs (ALTER DEFAULT PRIVILEGES is not retroactive),
-- and every existing application table/view already carries explicit grants
-- from 20261113001300_grants.sql and later migrations, so nothing in the app
-- loses access. Future objects should state their grants explicitly.
--
-- Not touched: sequences, supabase_admin's own default ACL (not ours to alter),
-- and any existing table's privileges.
--
-- Depends on: 20261115000400_staff_pii.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Remaining staff views: anon/PUBLIC lose everything, authenticated keeps r
-- ---------------------------------------------------------------------------
revoke all privileges
  on table public.staff_ticket_orders,
           public.staff_tickets,
           public.staff_offer_redemptions
  from public, anon, authenticated;

grant select
  on table public.staff_ticket_orders,
           public.staff_tickets,
           public.staff_offer_redemptions
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Future objects created by the migration role stop inheriting ALL
-- ---------------------------------------------------------------------------
alter default privileges for role current_user in schema public
  revoke all on tables from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Self-check
-- ---------------------------------------------------------------------------
do $$
declare
  v_view text;
begin
  foreach v_view in array array[
    'staff_ticket_orders', 'staff_tickets', 'staff_offer_redemptions'
  ] loop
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

  if exists (
    select 1
    from pg_default_acl d
    cross join lateral aclexplode(d.defaclacl) a
    where d.defaclrole = (select oid from pg_roles where rolname = current_user)
      and d.defaclnamespace = 'public'::regnamespace
      and d.defaclobjtype = 'r'
      and a.grantee in (0, 'anon'::regrole, 'authenticated'::regrole)
  ) then
    raise exception 'hardening failed: default table ACL still grants public/anon/authenticated';
  end if;
end;
$$;
