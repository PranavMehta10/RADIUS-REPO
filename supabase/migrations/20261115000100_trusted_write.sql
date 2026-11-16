-- ============================================================================
-- RADIUS — 15000100: trusted-write tokens (one-shot per (txid, scope))
-- ============================================================================
-- Replaces the legacy `radius.internal_write` GUC pattern.
--
-- Design:
--   * private.mark_trusted_write(scope)  — defender-only; inserts one token
--     bound to (txid_current(), scope). Never executable by client roles.
--   * private.is_trusted_write(scope)    — consumes THE token (delete) for the
--     current transaction; returns true iff one existed, or caller is
--     service_role (JWT-derived, unreachable from anon/authenticated).
--   * private.is_trusted_write()         — legacy compatibility shim retained
--     because deployed trigger bodies (0002/0006/0009/0011/0012 ...) call it.
--     Returns true ONLY for service_role; it does not read radius.internal_write
--     or any other client-controlled GUC. Do not add new calls to it.
--   * Every privileged writer marks immediately before its single-row update;
--     every protected trigger consumes a token scoped to itself. A caller can
--     never mint or replay trust for their own statements.
--
-- Scopes used by this program:
--   rating:businesses   refresh_business_rating -> protect_business_write
--   postlikes:posts     refresh_post_like_count -> protect_post_write counter branch
--   offers:counter      enforce_offer_redemption -> protect_offer_write
--   tickettypes:inventory protect_ticket_order_write -> protect_ticket_type_write
--   approval:businesses submit/admin RPCs -> protect_listing_approval (*_listing tables)
--   approval:events     same
--   approval:campaigns  same
-- ============================================================================

create table private.trusted_write_markers (
  txid       bigint      not null,
  scope      text        not null,
  created_at timestamptz not null default now(),
  primary key (txid, scope)
);

comment on table private.trusted_write_markers is
  'One-shot per-(txid, scope) trust tokens for RADIUS maintenance writes. Never client-writable, RLS-default-deny, zero grants.';

alter table private.trusted_write_markers enable row level security;
-- No policies: default-deny for everyone except the table owner.
revoke all on private.trusted_write_markers from public, anon, authenticated, service_role;

create or replace function private.mark_trusted_write(p_scope text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.trusted_write_markers (txid, scope)
  values (txid_current(), p_scope)
  on conflict do nothing;

  -- Best-effort hygiene: drop tokens older than one day.
  delete from private.trusted_write_markers where created_at < now() - interval '1 day';
end;
$$;

revoke all on function private.mark_trusted_write(text) from public, anon, authenticated, service_role;

create or replace function private.is_trusted_write(p_scope text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_found boolean;
begin
  delete from private.trusted_write_markers
   where txid = txid_current() and scope = p_scope
  returning true into v_found;

  return coalesce((select coalesce((select auth.role()), '') = 'service_role'), false)
      or coalesce(v_found, false);
end;
$$;

revoke all on function private.is_trusted_write(text) from public, anon, authenticated, service_role;

-- The legacy no-argument is_trusted_write() is PRESERVED as a compatibility
-- shim: many existing trigger functions call it. They run SECURITY DEFINER as
-- the migration owner, so they do not rely on role grants at runtime; if the
-- owning roles are ever not superuser/owner, grant EXECUTE to that role
-- directly (never to anon/authenticated).
create or replace function private.is_trusted_write()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.role()), '') = 'service_role';
$$;

comment on function private.is_trusted_write() is
  'Compatibility shim: true only for service_role transactions. Does NOT read any client-controlled GUC. Prefer scoped is_trusted_write(text) in new code.';

revoke all on function private.is_trusted_write() from public, anon, authenticated, service_role;
-- No new callers expected; retained only so deployed triggers keep working.
-- Callers that require maintenance-trust (counters/ratings/approvals) MUST use
-- the scoped token path instead.
