-- ============================================================================
-- RADIUS — 15000200: public profiles — opt-in discovery, safe projection
-- ============================================================================
-- profiles stays private to its owner. public.public_profiles becomes an
-- opt-in, safe-column projection. Own-row editing is unchanged.
-- Depends on: 20261113000200_accounts_permissions.sql
-- Feeds:      20261115000300_listing_approval.sql (attribution consent)
-- ============================================================================

-- 1. Two independent consent flags; BOTH default false.
alter table public.profiles
  add column if not exists is_discoverable boolean not null default false;

alter table public.profiles
  add column if not exists show_public_attribution boolean not null default false;

comment on column public.profiles.is_discoverable is
  'Consent 1 of 2: listed in public.public_profiles (opt-in directory). Default false.';
comment on column public.profiles.show_public_attribution is
  'Consent 2 of 2: author display name / avatar shown on public reviews & posts. Default false.';

-- 2. Immutable identity guard
create or replace function private.protect_profile_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.id is distinct from old.id then
    raise exception 'profiles.id cannot be changed';
  end if;

  if new.created_at is distinct from old.created_at then
    raise exception 'profiles.created_at cannot be changed';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_profile_write() from public, anon, authenticated, service_role;

create trigger profiles_protect_write
  before insert or update on public.profiles
  for each row execute function private.protect_profile_write();

-- 3. Attribution consent predicate — single source of truth (owner-side)
create or replace function private.attribution_consent(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.is_discoverable
      and p.show_public_attribution
  );
$$;

revoke all on function private.attribution_consent(uuid) from public, anon, authenticated, service_role;

-- 4. Recreate the public projection: opt-in only, safe columns only
create or replace view public.public_profiles
with (security_barrier = true) as
select
  id,
  username,
  display_name,
  bio,
  avatar_path,
  avatar_crop,
  city,
  created_at
from public.profiles
where is_discoverable = true;

comment on view public.public_profiles is
  'Discoverable-by-choice profiles (consent: is_discoverable). Safe columns only; never phone/date_of_birth/preferences/email/flags.';

revoke all on public.public_profiles from public, anon, authenticated;
grant select on public.public_profiles to anon, authenticated;

-- Live row (<1 expected pre-launch) simply remains hidden until opt-in.
-- ============================================================================
