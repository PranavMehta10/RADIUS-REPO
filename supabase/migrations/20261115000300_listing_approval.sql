-- ============================================================================
-- RADIUS — 15000300: listing approval gate, attribution, trigger rework
-- ============================================================================
-- Applies: approved gate on businesses/events/campaigns; platform review;
--          public counters only on approved+published listings; author
--          attribution snapshots (two-flag consent); material-edit re-review;
--          counter triggers via one-shot tokens (15000100).
-- Depends on: 20261115000100_trusted_write.sql, 20261115000200_public_profiles.sql
--             and upstream 0002/0005/0006/0007/0008/0009/0011.
-- ============================================================================

-- ============================================================================
-- 1. Platform admin allow-list + append-only audit (no client access)
-- ============================================================================

create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  is_active   boolean not null default true,
  note        text,
  created_at  timestamptz not null default now(),
  constraint platform_admins_note_length check (note is null or char_length(note) <= 200)
);

comment on table public.platform_admins is
  'Platform reviewers. Insert via SQL editor / service_role only. No client access.';
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;
grant select on public.platform_admins to service_role;

create table public.listing_approval_events (
  id            uuid primary key default gen_random_uuid(),
  listing_type  text not null,
  listing_id    uuid not null,
  from_status   public.content_status not null,
  to_status     public.content_status not null,
  actor_id      uuid not null references auth.users (id) on delete restrict,
  review_note   text,
  created_at    timestamptz not null default now(),
  constraint listing_approval_events_type_valid
    check (listing_type in ('business', 'event', 'campaign')),
  constraint listing_approval_events_note_length
    check (review_note is null or char_length(review_note) <= 1000)
);

comment on table public.listing_approval_events is
  'Append-only approval audit. Written only by submit_listing/admin_review_listing. Unchangeable by anyone (trigger).';

create index listing_approval_events_listing_idx
  on public.listing_approval_events (listing_type, listing_id, created_at desc);
create index listing_approval_events_actor_idx
  on public.listing_approval_events (actor_id, created_at desc);

alter table public.listing_approval_events enable row level security;
revoke all on public.listing_approval_events from public, anon, authenticated;
grant select on public.listing_approval_events to service_role;

create or replace function private.protect_approval_events_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'listing_approval_events is append-only';
end;
$$;

revoke all on function private.protect_approval_events_write() from public, anon, authenticated, service_role;

-- Row-level guard (UPDATE/DELETE)
create trigger listing_approval_events_append_only
  before update or delete on public.listing_approval_events
  for each row execute function private.protect_approval_events_write();

-- Statement-level guard (TRUNCATE is never row-level in PostgreSQL)
create trigger listing_approval_events_no_truncate
  before truncate on public.listing_approval_events
  for each statement execute function private.protect_approval_events_write();

-- ============================================================================
-- 2. Admin verification helper (trusted boundary, auth.uid()-driven)
-- ============================================================================
create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_admins a
    where a.user_id = (select auth.uid())
      and a.is_active
  );
$$;

revoke all on function private.is_platform_admin() from public, anon;
grant execute on function private.is_platform_admin() to authenticated;

-- ============================================================================
-- 3. Approval columns (content_status) + note, approved_at/by
-- ============================================================================
alter table public.businesses
  add column if not exists approval_status public.content_status not null default 'draft',
  add column if not exists review_note text,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users (id);

alter table public.events
  add column if not exists approval_status public.content_status not null default 'draft',
  add column if not exists review_note text,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users (id);

alter table public.creator_campaigns
  add column if not exists approval_status public.content_status not null default 'draft',
  add column if not exists review_note text,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users (id);

alter table public.businesses
  add constraint businesses_review_note_length
    check (review_note is null or char_length(review_note) <= 1000);
alter table public.events
  add constraint events_review_note_length
    check (review_note is null or char_length(review_note) <= 1000);
alter table public.creator_campaigns
  add constraint creator_campaigns_review_note_length
    check (review_note is null or char_length(review_note) <= 1000);

-- Pre-gate rows that were live remain visible in staging fixtures.
update public.businesses        set approval_status = 'approved' where status = 'published';
update public.events            set approval_status = 'approved' where status = 'published';
update public.creator_campaigns set approval_status = 'approved' where status = 'open';

-- ============================================================================
-- 4. Listing approval pin — INSERT pin, field pin, lifecycle pin, material
--    edit demotion. Single authority; trusted callers return early.
-- ============================================================================
create or replace function private.protect_listing_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scope text;
begin
  -- Non-trusted births are forced draft.
  if tg_op = 'INSERT' then
    if coalesce((select auth.role()), '') <> 'service_role' then
      new.approval_status := 'draft';
      new.review_note     := null;
      new.approved_at     := null;
      new.approved_by     := null;
      new.status          := 'draft';
    end if;
    return new;
  end if;

  -- Trusted callers pass untouched (service_role or a one-shot token is
  -- consumed here; exactly one call/row so the token can't be replayed).
  v_scope := case tg_table_name
               when 'businesses'        then 'approval:businesses'
               when 'events'            then 'approval:events'
               when 'creator_campaigns' then 'approval:campaigns'
             end;

  if private.is_trusted_write(v_scope) then
    return new;
  end if;

  -- Pin: approval fields only move via trusted writers (RPCs consume tokens).
  if new.approval_status is distinct from old.approval_status
     or new.review_note  is distinct from old.review_note
     or new.approved_at  is distinct from old.approved_at
     or new.approved_by  is distinct from old.approved_by then
    raise exception 'listing approval fields are managed by RADIUS review';
  end if;

  -- Lifecycle pin: never enter a live state before approval.
  if tg_table_name = 'events'
     and new.status = 'published' and new.status is distinct from old.status
     and coalesce(new.approval_status, 'rejected') <> 'approved' then
    raise exception 'an event cannot be published before platform approval';
  end if;
  if tg_table_name = 'creator_campaigns'
     and new.status = 'open' and new.status is distinct from old.status
     and coalesce(new.approval_status, 'rejected') <> 'approved' then
    raise exception 'a campaign cannot be opened before platform approval';
  end if;
  if tg_table_name = 'businesses'
     and new.status = 'published' and new.status is distinct from old.status
     and coalesce(new.approval_status, 'rejected') <> 'approved' then
    raise exception 'a business cannot be published before platform approval';
  end if;

  -- Material edits on an APPROVED row force re-review.
  if old.approval_status = 'approved' and new.approval_status = 'approved' then
    if tg_table_name = 'businesses' and (
         new.slug, new.name, new.business_type, new.tagline, new.description,
         new.cuisine, new.price_level, new.avg_cost_for_two, new.currency,
         new.address_line1, new.address_line2, new.locality, new.sector, new.city,
         new.state, new.postal_code, new.country, new.latitude, new.longitude,
         new.timezone, new.hours, new.phone, new.email, new.website,
         new.instagram, new.cover_path, new.logo_path
       ) is distinct from (
         old.slug, old.name, old.business_type, old.tagline, old.description,
         old.cuisine, old.price_level, old.avg_cost_for_two, old.currency,
         old.address_line1, old.address_line2, old.locality, old.sector, old.city,
         old.state, old.postal_code, old.country, old.latitude, old.longitude,
         old.timezone, old.hours, old.phone, old.email, old.website,
         old.instagram, old.cover_path, old.logo_path
       ) then
      new.approval_status := 'pending';
      new.approved_at := null; new.approved_by := null; new.review_note := null;
      insert into public.listing_approval_events
        (listing_type, listing_id, from_status, to_status, actor_id, review_note)
      values ('business', old.id, 'approved', 'pending', (select auth.uid()), 'material edit');
    end if;

    if tg_table_name = 'events' and (
         new.slug, new.title, new.description, new.event_type,
         new.starts_at, new.ends_at, new.timezone, new.age_limit, new.cover_path
       ) is distinct from (
         old.slug, old.title, old.description, old.event_type,
         old.starts_at, old.ends_at, old.timezone, old.age_limit, old.cover_path
       ) then
      new.approval_status := 'pending';
      new.approved_at := null; new.approved_by := null; new.review_note := null;
      insert into public.listing_approval_events
        (listing_type, listing_id, from_status, to_status, actor_id, review_note)
      values ('event', old.id, 'approved', 'pending', (select auth.uid()), 'material edit');
    end if;

    if tg_table_name = 'creator_campaigns' and (
         new.slug, new.title, new.brief, new.deliverables,
         new.budget_total, new.currency, new.max_creators,
         new.applications_close_at, new.starts_at, new.ends_at, new.cover_path
       ) is distinct from (
         old.slug, old.title, old.brief, old.deliverables,
         old.budget_total, old.currency, old.max_creators,
         old.applications_close_at, old.starts_at, old.ends_at, old.cover_path
       ) then
      new.approval_status := 'pending';
      new.approved_at := null; new.approved_by := null; new.review_note := null;
      insert into public.listing_approval_events
        (listing_type, listing_id, from_status, to_status, actor_id, review_note)
      values ('campaign', old.id, 'approved', 'pending', (select auth.uid()), 'material edit');
    end if;
  end if;

  return new;
end;
$$;

create trigger businesses_protect_approval
  before insert or update on public.businesses
  for each row execute function private.protect_listing_approval();

create trigger events_protect_approval
  before insert or update on public.events
  for each row execute function private.protect_listing_approval();

create trigger creator_campaigns_protect_approval
  before insert or update on public.creator_campaigns
  for each row execute function private.protect_listing_approval();

-- ============================================================================
-- 5. Reworked visibility helpers (approved + published)
-- ============================================================================
create or replace function private.is_business_public(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.businesses b
    where b.id = target_business_id
      and b.status = 'published'
      and b.approval_status = 'approved'
  );
$$;

create or replace function private.is_menu_section_public(target_section_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.menu_sections s
    where s.id = target_section_id
      and s.is_active = true
      and private.is_business_public(s.business_id)
  );
$$;

create or replace function private.is_event_public(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.events e
    where e.id = target_event_id
      and e.status = 'published'
      and e.approval_status = 'approved'
      and private.is_business_public(e.business_id)
  );
$$;

create or replace function private.is_campaign_open(target_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.creator_campaigns c
    where c.id = target_campaign_id
      and c.status = 'open'
      and c.approval_status = 'approved'
      and (c.applications_close_at is null or c.applications_close_at > now())
      and private.is_business_public(c.business_id)
  );
$$;

-- Read-only predicates used by policies (no write side effects, no tokens)
create or replace function private.can_view_review(target_review_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.reviews r
    where r.id = target_review_id
      and (
        (r.status = 'approved' and private.is_business_public(r.business_id))
        or r.author_id = (select auth.uid())
        or private.is_business_member(
             r.business_id,
             array['owner', 'manager']::public.membership_role[]
           )
      )
  );
$$;

create or replace function private.can_view_post(target_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.posts p
    where p.id = target_post_id
      and (
        (p.status = 'approved'
         and (p.business_id is null or private.is_business_public(p.business_id)))
        or p.author_id = (select auth.uid())
        or (p.business_id is not null
            and private.is_business_member(
                  p.business_id,
                  array['owner', 'manager']::public.membership_role[]
                ))
      )
  );
$$;

-- ============================================================================
-- 6. Submission RPC — owner/manager; actor = auth.uid()
-- ============================================================================
create or replace function public.submit_listing(p_listing_type text, p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business_id uuid;
  v_from        public.content_status;
begin
  if p_listing_type not in ('business', 'event', 'campaign') then
    raise exception 'unknown listing type: %', p_listing_type;
  end if;

  if p_listing_type = 'business' then
    select b.id, b.approval_status into v_business_id, v_from
    from public.businesses b where b.id = p_listing_id;
  elsif p_listing_type = 'event' then
    select e.business_id, e.approval_status into v_business_id, v_from
    from public.events e where e.id = p_listing_id;
  else
    select c.business_id, c.approval_status into v_business_id, v_from
    from public.creator_campaigns c where c.id = p_listing_id;
  end if;

  if v_business_id is null then
    raise exception 'listing not found';
  end if;

  if not private.is_business_member(
         v_business_id,
         array['owner', 'manager']::public.membership_role[]) then
    raise exception 'only owners and managers of this listing can submit it';
  end if;

  if v_from not in ('draft', 'rejected') then
    raise exception 'this listing is not in a submittable state (current: %)', v_from;
  end if;

  perform private.mark_trusted_write(
    case p_listing_type
      when 'business' then 'approval:businesses'
      when 'event'    then 'approval:events'
      else                 'approval:campaigns'
    end
  );

  if p_listing_type = 'business' then
    update public.businesses
       set approval_status = 'pending',
           status = case when status = 'draft' then 'pending_review' else status end,
           review_note = null
     where id = p_listing_id and approval_status in ('draft', 'rejected');
  elsif p_listing_type = 'event' then
    update public.events
       set approval_status = 'pending', review_note = null
     where id = p_listing_id and approval_status in ('draft', 'rejected');
  else
    update public.creator_campaigns
       set approval_status = 'pending', review_note = null
     where id = p_listing_id and approval_status in ('draft', 'rejected');
  end if;

  insert into public.listing_approval_events
    (listing_type, listing_id, from_status, to_status, actor_id, review_note)
  values (p_listing_type, p_listing_id, v_from, 'pending', (select auth.uid()), null);
end;
$$;

revoke all on function public.submit_listing(text, uuid) from public, anon;
grant execute on function public.submit_listing(text, uuid) to authenticated;

-- ============================================================================
-- 7. Review RPC — platform administrators only; auth.uid() verified server-side
-- ============================================================================
create or replace function public.admin_review_listing(
  p_listing_type text,
  p_listing_id   uuid,
  p_decision     public.content_status,
  p_review_note  text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from public.content_status;
begin
  if not private.is_platform_admin() then
    raise exception 'only an active platform admin can review listings';
  end if;

  if p_listing_type not in ('business', 'event', 'campaign') then
    raise exception 'unknown listing type: %', p_listing_type;
  end if;

  if p_decision not in ('approved', 'rejected', 'removed') then
    raise exception 'decision must be approved, rejected or removed';
  end if;

  if p_review_note is not null and char_length(p_review_note) > 1000 then
    raise exception 'review note is limited to 1000 characters';
  end if;

  if p_listing_type = 'business' then
    select b.approval_status into v_from from public.businesses b where b.id = p_listing_id;
  elsif p_listing_type = 'event' then
    select e.approval_status into v_from from public.events e where e.id = p_listing_id;
  else
    select c.approval_status into v_from from public.creator_campaigns c where c.id = p_listing_id;
  end if;

  if v_from is null then
    raise exception 'listing not found';
  end if;

  -- Transition rules: pending -> approved|rejected ; pending|approved -> removed.
  if p_decision in ('approved', 'rejected') and v_from <> 'pending' then
    raise exception 'only a pending listing can be % (current: %)', p_decision, v_from;
  end if;
  if p_decision = 'removed' and v_from not in ('pending', 'approved') then
    raise exception 'only a pending or approved listing can be removed (current: %)', v_from;
  end if;

  perform private.mark_trusted_write(
    case p_listing_type
      when 'business' then 'approval:businesses'
      when 'event'    then 'approval:events'
      else                 'approval:campaigns'
    end
  );

  if p_listing_type = 'business' then
    update public.businesses
       set approval_status = p_decision,
           review_note     = p_review_note,
           approved_at     = case when p_decision = 'approved' then now() else null end,
           approved_by     = case when p_decision = 'approved' then (select auth.uid()) else null end,
           status          = case when p_decision = 'approved' and status = 'pending_review'
                                  then 'published' else status end
     where id = p_listing_id and approval_status = v_from;
  elsif p_listing_type = 'event' then
    update public.events
       set approval_status = p_decision,
           review_note     = p_review_note,
           approved_at     = case when p_decision = 'approved' then now() else null end,
           approved_by     = case when p_decision = 'approved' then (select auth.uid()) else null end
     where id = p_listing_id and approval_status = v_from;
  else
    update public.creator_campaigns
       set approval_status = p_decision,
           review_note     = p_review_note,
           approved_at     = case when p_decision = 'approved' then now() else null end,
           approved_by     = case when p_decision = 'approved' then (select auth.uid()) else null end
     where id = p_listing_id and approval_status = v_from;
  end if;

  insert into public.listing_approval_events
    (listing_type, listing_id, from_status, to_status, actor_id, review_note)
  values (p_listing_type, p_listing_id, v_from, p_decision, (select auth.uid()), p_review_note);
end;
$$;

revoke all on function public.admin_review_listing(text, uuid, public.content_status, text) from public, anon;
grant execute on function public.admin_review_listing(text, uuid, public.content_status, text) to authenticated;

-- ============================================================================
-- 8. Author attribution — complete function + triggers
-- ============================================================================

alter table public.reviews
  add column if not exists author_display_name text,
  add column if not exists author_avatar_path  text;

alter table public.posts
  add column if not exists author_display_name text,
  add column if not exists author_avatar_path  text;

-- Creation-time attribution is consent-gated; client input is discarded.
create or replace function private.set_author_attribution_on_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'reviews' then
    if private.attribution_consent(new.author_id) then
      select p.display_name, p.avatar_path
        into new.author_display_name, new.author_avatar_path
      from public.profiles p where p.id = new.author_id;
    else
      new.author_display_name := null;
      new.author_avatar_path  := null;
    end if;
  elsif tg_table_name = 'posts' then
    if private.attribution_consent(new.author_id) then
      select p.display_name, p.avatar_path
        into new.author_display_name, new.author_avatar_path
      from public.profiles p where p.id = new.author_id;
    else
      new.author_display_name := null;
      new.author_avatar_path  := null;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.set_author_attribution_on_insert() from public, anon, authenticated, service_role;

create trigger reviews_set_attribution
  before insert on public.reviews
  for each row execute function private.set_author_attribution_on_insert();

create trigger posts_set_attribution
  before insert on public.posts
  for each row execute function private.set_author_attribution_on_insert();

-- Profile consent / name / avatar changes re-sync both tables (deterministic).
create or replace function private.sync_author_attribution()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op <> 'UPDATE' then
    return new;
  end if;

  if new.display_name            is distinct from old.display_name
     or new.avatar_path          is distinct from old.avatar_path
     or new.is_discoverable      is distinct from old.is_discoverable
     or new.show_public_attribution is distinct from old.show_public_attribution then

    if private.attribution_consent(new.id) then
      update public.reviews r
         set author_display_name = new.display_name,
             author_avatar_path  = new.avatar_path
       where r.author_id = new.id
         and (r.author_display_name is distinct from new.display_name
           or r.author_avatar_path  is distinct from new.avatar_path);
      update public.posts p_row
         set author_display_name = new.display_name,
             author_avatar_path  = new.avatar_path
       where p_row.author_id = new.id
         and (p_row.author_display_name is distinct from new.display_name
           or p_row.author_avatar_path  is distinct from new.avatar_path);
    else
      update public.reviews r
         set author_display_name = null, author_avatar_path = null
       where r.author_id = new.id
         and (r.author_display_name is not null or r.author_avatar_path is not null);
      update public.posts p_row
         set author_display_name = null, author_avatar_path = null
       where p_row.author_id = new.id
         and (p_row.author_display_name is not null or p_row.author_avatar_path is not null);
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.sync_author_attribution() from public, anon, authenticated, service_role;

create trigger profiles_sync_author_attribution
  after update on public.profiles
  for each row execute function private.sync_author_attribution();

-- Snapshot columns are writable only to null, or to the live profile value.
-- Author edits to snapshot text alone are reverted; the sync triggers own the rest.
create or replace function private.restrict_author_snapshot_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.author_display_name is distinct from old.author_display_name
     or new.author_avatar_path  is distinct from old.author_avatar_path then
    if (
         (new.author_display_name is null or
          new.author_display_name = (select display_name from public.profiles where id = new.author_id))
         and
         (new.author_avatar_path is null or
          new.author_avatar_path = (select avatar_path from public.profiles where id = new.author_id))
       ) then
      null; -- consent-consistent (scrub / re-sync / rename)
    else
      new.author_display_name := old.author_display_name;
      new.author_avatar_path  := old.author_avatar_path;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.restrict_author_snapshot_change() from public, anon, authenticated, service_role;

create trigger reviews_restrict_snapshot
  before update on public.reviews
  for each row execute function private.restrict_author_snapshot_change();

create trigger posts_restrict_snapshot
  before update on public.posts
  for each row execute function private.restrict_author_snapshot_change();

-- ============================================================================
-- 9. Enforcement rework — complete review/post guards with attribution pinning
-- ============================================================================

create or replace function private.protect_review_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted boolean := coalesce((select auth.role()), '') = 'service_role';
  booking_valid boolean := false;
  is_author boolean;
  is_moderator boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.status := 'pending';
      new.visit_verified := false;
      new.author_id := (select auth.uid());

      if not private.is_business_public(new.business_id) then
        raise exception 'reviews can only be written for published, approved businesses';
      end if;
    end if;

    if new.booking_id is not null then
      select exists (
        select 1 from public.bookings b
        where b.id = new.booking_id
          and b.customer_id = new.author_id
          and b.business_id = new.business_id
          and b.status in ('completed', 'seated')
      ) into booking_valid;
      if not booking_valid then
        raise exception 'a review can only reference your own completed visit to this business';
      end if;
      if not trusted then
        new.visit_verified := true;
      end if;
    end if;
    return new;
  end if;

  -- UPDATE
  if new.business_id is distinct from old.business_id
     or new.author_id    is distinct from old.author_id
     or new.booking_id   is distinct from old.booking_id
     or new.created_at   is distinct from old.created_at then
    raise exception 'review author, business and visit cannot be changed';
  end if;

  if not trusted and new.visit_verified is distinct from old.visit_verified then
    raise exception 'review verification is set by RADIUS from a completed booking';
  end if;

  if not trusted and old.status = 'removed' then
    raise exception 'this review has been removed';
  end if;

  is_author    := old.author_id = (select auth.uid());
  is_moderator := private.is_business_member(
    old.business_id, array['owner', 'manager']::public.membership_role[]);

  if not is_author and not is_moderator then
    raise exception 'only the author can edit a review; owners and managers moderate it';
  end if;

  if not is_author
     and (new.rating is distinct from old.rating
       or new.title  is distinct from old.title
       or new.content is distinct from old.content
       or new.favorite_dish is distinct from old.favorite_dish) then
    raise exception 'businesses can only change the publication state of a review';
  end if;

  if not trusted and new.status is distinct from old.status then
    if not is_moderator then
      raise exception 'only owners and managers can moderate a review';
    end if;
  end if;

  if not trusted and is_author and not is_moderator and old.status = 'approved' then
    new.status := 'pending';
  end if;

  return new;
end;
$$;

create or replace function private.protect_post_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted boolean := coalesce((select auth.role()), '') = 'service_role';
  is_author boolean;
  is_moderator boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.author_id := (select auth.uid());
      new.status := 'pending';
      new.like_count := 0;
      new.comment_count := 0;
      new.published_at := null;
      new.author_type := case
        when new.business_id is not null and private.is_business_member(new.business_id)
          then 'business'
        else 'customer'
      end;

      if new.business_id is not null
         and not private.is_business_public(new.business_id)
         and not private.is_business_member(new.business_id) then
        raise exception 'posts can only reference a published, approved business';
      end if;
    end if;
    return new;
  end if;

  if new.author_id is distinct from old.author_id
     or new.business_id is distinct from old.business_id
     or new.author_type is distinct from old.author_type
     or new.created_at is distinct from old.created_at then
    raise exception 'post author, venue and creation time cannot be changed';
  end if;

  if trusted then
    if new.status = 'approved' and new.published_at is null then
      new.published_at := now();
    elsif new.status <> 'approved' then
      new.published_at := null;
    end if;
    return new;
  end if;

  if new.published_at is distinct from old.published_at then
    raise exception 'post engagement counters are maintained by RADIUS';
  end if;

  if new.like_count is distinct from old.like_count
     or new.comment_count is distinct from old.comment_count then
    if not private.is_trusted_write('postlikes:posts') then
      raise exception 'post engagement counters are maintained by RADIUS';
    end if;
  end if;

  is_author    := old.author_id = (select auth.uid());
  is_moderator := old.business_id is not null
    and private.is_business_member(old.business_id,
        array['owner', 'manager']::public.membership_role[]);

  if not is_author and not is_moderator then
    raise exception 'only the author or a venue manager can change this post';
  end if;

  if is_author and not is_moderator then
    if new.status is distinct from old.status
       and new.status not in ('draft', 'pending') then
      raise exception 'authors cannot approve their own posts';
    end if;
    if old.status = 'approved' then
      new.status := 'pending';
      new.published_at := null;
    end if;
  else
    if new.caption is distinct from old.caption
       or new.kind is distinct from old.kind
       or new.tag is distinct from old.tag
       or new.music_label is distinct from old.music_label then
      raise exception 'moderators can only change the publication state of a post';
    end if;
    if new.status = 'approved' then
      new.published_at := coalesce(old.published_at, now());
    elsif old.status = 'approved' and new.status <> 'approved' then
      new.published_at := null;
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.enforce_offer_redemption()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  offer_row          public.offers%rowtype;
  used_by_user       integer;
  trusted            boolean := coalesce((select auth.role()), '') = 'service_role';
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.user_id := (select auth.uid());
      new.status := 'reserved';
      new.redeemed_at := null;
      new.discount_applied := 0;
    end if;

    select * into offer_row
    from public.offers
    where id = new.offer_id
    for update;

    if not found then
      raise exception 'offer does not exist';
    end if;

    if not trusted then
      if offer_row.status <> 'active'
         or offer_row.starts_at > now()
         or (offer_row.ends_at is not null and offer_row.ends_at <= now()) then
        raise exception 'this offer is not currently available';
      end if;
      if not private.is_business_public(offer_row.business_id) then
        raise exception 'this offer is not publicly available';
      end if;
    end if;

    if offer_row.max_redemptions is not null
       and offer_row.redemption_count >= offer_row.max_redemptions then
      raise exception 'this offer has reached its redemption limit';
    end if;

    perform pg_advisory_xact_lock(
      hashtextextended(new.offer_id::text || ':' || coalesce(new.user_id::text, ''), 424242)
    );

    select count(*) into used_by_user
    from public.offer_redemptions
    where offer_id = new.offer_id
      and user_id = new.user_id
      and status in ('reserved', 'redeemed');

    if used_by_user >= offer_row.per_user_limit then
      raise exception 'this customer has reached the per-user redemption limit';
    end if;

    perform private.mark_trusted_write('offers:counter');
    update public.offers
       set redemption_count = redemption_count + 1
     where id = new.offer_id;

    return new;
  end if;

  -- UPDATE
  if new.offer_id is distinct from old.offer_id
     or new.user_id    is distinct from old.user_id
     or new.redemption_code is distinct from old.redemption_code
     or new.created_at is distinct from old.created_at then
    raise exception 'redemption identity fields cannot be changed';
  end if;

  if new.status is distinct from old.status then
    if not trusted then
      if not (
        (old.status = 'reserved' and new.status in ('redeemed', 'cancelled', 'expired'))
        or (old.status = 'redeemed' and new.status = 'cancelled')
      ) then
        raise exception 'invalid redemption status transition from % to %', old.status, new.status;
      end if;
    end if;

    if new.status = 'redeemed' and new.redeemed_at is null then
      new.redeemed_at := now();
    end if;

    if old.status in ('reserved', 'redeemed')
       and new.status in ('cancelled', 'expired') then
      perform private.mark_trusted_write('offers:counter');
      update public.offers
         set redemption_count = greatest(redemption_count - 1, 0)
       where id = old.offer_id;
    end if;
  end if;

  if not trusted and new.discount_applied is distinct from old.discount_applied then
    if not private.is_business_member(
      (select o.business_id from public.offers o where o.id = old.offer_id),
      array['owner', 'manager', 'staff']::public.membership_role[]
    ) then
      raise exception 'only the venue can record an applied discount';
    end if;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 10. Booking write gate — approval-aware INSERT gate
-- ============================================================================
create or replace function private.protect_booking_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  trusted boolean := coalesce((select auth.role()), '') = 'service_role';
  is_customer boolean;
  is_manager boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.status := 'pending';
      new.payment_status := 'unpaid';
      new.payment_method := null;
      new.payment_reference := null;
      new.paid_at := null;
      new.deposit_amount := 0;
      new.total_amount := 0;
      new.currency := coalesce(
        (select b.currency from public.businesses b where b.id = new.business_id),
        'INR'
      );
      new.refund_status := 'none';
      new.refund_amount := 0;
      new.refunded_at := null;
      new.confirmed_at := null;
      new.cancelled_at := null;
      new.cancellation_reason := null;

      if not (
        private.is_business_public(new.business_id)
        and exists (
          select 1 from public.businesses b
          where b.id = new.business_id and b.booking_available = true
        )
      ) then
        raise exception 'this business is not accepting bookings';
      end if;
    end if;
    return new;
  end if;

  if new.business_id is distinct from old.business_id
     or new.customer_id is distinct from old.customer_id
     or new.created_at is distinct from old.created_at then
    raise exception 'booking business, customer and creation time cannot be changed';
  end if;

  if not trusted and (
    new.payment_status is distinct from old.payment_status
    or new.payment_method is distinct from old.payment_method
    or new.payment_reference is distinct from old.payment_reference
    or new.paid_at is distinct from old.paid_at
    or new.total_amount is distinct from old.total_amount
    or new.deposit_amount is distinct from old.deposit_amount
    or new.currency is distinct from old.currency
    or new.refund_status is distinct from old.refund_status
    or new.refund_amount is distinct from old.refund_amount
    or new.refunded_at is distinct from old.refunded_at
  ) then
    raise exception 'booking payment and refund fields are managed by the payment service';
  end if;

  is_customer := old.customer_id = (select auth.uid());

  if not trusted then
    if is_customer and old.status in ('completed', 'cancelled', 'declined', 'no_show') then
      raise exception 'this booking is closed and can no longer be changed';
    end if;

    if new.status is distinct from old.status then
      if is_customer then
        if not (old.status in ('pending', 'confirmed') and new.status = 'cancelled') then
          raise exception 'customers can only cancel their booking';
        end if;
      else
        is_manager := private.is_business_member(
          old.business_id, array['owner', 'manager']::public.membership_role[]);
        if not is_manager then
          raise exception 'only the customer or a business manager can change booking status';
        end if;
        if not (
          (old.status = 'pending' and new.status in ('confirmed', 'declined', 'cancelled'))
          or (old.status = 'confirmed' and new.status in ('seated', 'completed', 'cancelled', 'no_show'))
        ) then
          raise exception 'invalid booking status transition from % to %', old.status, new.status;
        end if;
      end if;
    end if;
  end if;

  if new.status = 'cancelled' and new.cancelled_at is null then
    new.cancelled_at := now();
  end if;
  if new.status = 'confirmed' and new.confirmed_at is null then
    new.confirmed_at := now();
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 11. Visibility policies (complete map) — approval-aware + author gates
--     (Likes/policies requiring can_view_* are extended in 15000500.)
-- ============================================================================

drop policy if exists businesses_select_public_or_member on public.businesses;
create policy businesses_select_public_or_member
  on public.businesses for select to anon, authenticated
  using (
    private.is_business_public(id)
    or created_by = (select auth.uid())
    or private.is_business_member(id)
  );

drop policy if exists businesses_insert_creator on public.businesses;
create policy businesses_insert_creator
  on public.businesses for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and status = 'draft'
    and is_verified = false
    and rating_avg = 0
    and review_count = 0
  );

drop policy if exists reviews_select_public_own_or_business on public.reviews;
create policy reviews_select_public_own_or_business
  on public.reviews for select to anon, authenticated
  using (
    (status = 'approved' and private.is_business_public(business_id))
    or author_id = (select auth.uid())
    or private.is_business_member(
         business_id,
         array['owner', 'manager']::public.membership_role[]
       )
  );

drop policy if exists review_media_select_visible on public.review_media;
create policy review_media_select_visible
  on public.review_media for select to anon, authenticated
  using (private.can_view_review(review_id));

drop policy if exists events_insert_manager on public.events;
create policy events_insert_manager
  on public.events for insert to authenticated
  with check (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
    and created_by = (select auth.uid())
    and status = 'draft'
  );

drop policy if exists creator_campaigns_insert_manager on public.creator_campaigns;
create policy creator_campaigns_insert_manager
  on public.creator_campaigns for insert to authenticated
  with check (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
    and created_by = (select auth.uid())
    and status = 'draft'
  );

drop policy if exists creator_campaigns_select_public_member_or_participant
  on public.creator_campaigns;
create policy creator_campaigns_select_public_member_or_participant
  on public.creator_campaigns for select to anon, authenticated
  using (
    private.is_campaign_open(id)
    or private.is_business_member(business_id)
    or private.is_campaign_participant(id)
  );

drop policy if exists posts_select_public_own_or_venue on public.posts;
create policy posts_select_public_own_or_venue
  on public.posts for select to anon, authenticated
  using (
    (
      status = 'approved'
      and (business_id is null or private.is_business_public(business_id))
    )
    or author_id = (select auth.uid())
    or (
      business_id is not null
      and private.is_business_member(
            business_id,
            array['owner', 'manager']::public.membership_role[]
          )
    )
  );

drop policy if exists post_media_select_visible on public.post_media;
create policy post_media_select_visible
  on public.post_media for select to anon, authenticated
  using (private.can_view_post(post_id));

drop policy if exists post_likes_insert_own on public.post_likes;
create policy post_likes_insert_own
  on public.post_likes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_view_post(post_id)
  );

drop policy if exists post_saves_insert_own on public.post_saves;
create policy post_saves_insert_own
  on public.post_saves for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_view_post(post_id)
  );

drop policy if exists review_likes_insert_own on public.review_likes;
create policy review_likes_insert_own
  on public.review_likes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_view_review(review_id)
  );

drop policy if exists offer_redemptions_insert_own on public.offer_redemptions;
create policy offer_redemptions_insert_own
  on public.offer_redemptions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'reserved'
    and exists (
      select 1 from public.offers o
      where o.id = offer_id
        and o.status = 'active'
        and o.starts_at <= now()
        and (o.ends_at is null or o.ends_at > now())
        and private.is_business_public(o.business_id)
    )
  );

-- ============================================================================
-- 12. Counter trigger rework — one-shot tokens
-- ============================================================================
create or replace function private.refresh_business_rating()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_business uuid;
begin
  if tg_op = 'DELETE' then target_business := old.business_id;
  else target_business := new.business_id; end if;

  perform private.mark_trusted_write('rating:businesses');

  update public.businesses b
     set rating_avg = coalesce(stats.avg_rating, 0),
         review_count = coalesce(stats.review_count, 0)
    from (
      select round(avg(r.rating)::numeric, 2) as avg_rating,
             count(*)::integer as review_count
      from public.reviews r
      where r.business_id = target_business
        and r.status = 'approved'
    ) stats
   where b.id = target_business;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function private.refresh_post_like_count()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_post uuid;
  delta integer;
begin
  if tg_op = 'INSERT' then target_post := new.post_id; delta := 1;
  else target_post := old.post_id; delta := -1; end if;

  perform private.mark_trusted_write('postlikes:posts');
  update public.posts
     set like_count = greatest(like_count + delta, 0)
   where id = target_post;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function private.protect_ticket_order_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  trusted boolean := coalesce((select auth.role()), '') = 'service_role';
  tier public.ticket_types%rowtype;
  available integer;
  is_customer boolean;
  is_manager boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.customer_id := (select auth.uid());
      new.status := 'pending';
      new.payment_status := 'unpaid';
      new.payment_method := null;
      new.payment_reference := null;
      new.paid_at := null;
      new.cancelled_at := null;
      new.refund_status := 'none';
      new.refund_amount := 0;
      new.refunded_at := null;

      if not private.is_event_public(new.event_id) then
        raise exception 'tickets are only available for published events';
      end if;
    end if;

    select * into tier
    from public.ticket_types
    where id = new.ticket_type_id and event_id = new.event_id
    for update;

    if not found then
      raise exception 'ticket type does not belong to this event';
    end if;
    if not trusted and not tier.is_active then
      raise exception 'this ticket type is not on sale';
    end if;
    if not trusted and (tier.sales_start_at is not null and now() < tier.sales_start_at) then
      raise exception 'ticket sales have not started';
    end if;
    if not trusted and (tier.sales_end_at is not null and now() >= tier.sales_end_at) then
      raise exception 'ticket sales have ended';
    end if;
    if not trusted and new.quantity > tier.per_order_limit then
      raise exception 'at most % tickets can be bought per order', tier.per_order_limit;
    end if;

    available := tier.quantity_total - tier.quantity_sold;
    if new.quantity > available then
      raise exception 'only % tickets remain for this tier', available;
    end if;

    if not trusted then
      new.unit_price := tier.price;
      new.currency := tier.currency;
      new.subtotal := round(tier.price * new.quantity, 2);
      new.fees := 0;
      new.total_amount := new.subtotal;
    end if;

    perform private.mark_trusted_write('tickettypes:inventory');
    update public.ticket_types
       set quantity_sold = quantity_sold + new.quantity
     where id = new.ticket_type_id;

    return new;
  end if;

  -- UPDATE
  if new.event_id is distinct from old.event_id
     or new.ticket_type_id is distinct from old.ticket_type_id
     or new.customer_id is distinct from old.customer_id
     or new.order_code is distinct from old.order_code
     or new.created_at is distinct from old.created_at then
    raise exception 'ticket order identity fields cannot be changed';
  end if;

  is_customer := old.customer_id = (select auth.uid());
  is_manager := private.is_business_member(
    (select e.business_id from public.events e where e.id = old.event_id),
    array['owner', 'manager']::public.membership_role[]
  );

  if not trusted then
    if new.unit_price is distinct from old.unit_price
       or new.subtotal is distinct from old.subtotal
       or new.fees is distinct from old.fees
       or new.total_amount is distinct from old.total_amount
       or new.currency is distinct from old.currency
       or new.payment_status is distinct from old.payment_status
       or new.payment_method is distinct from old.payment_method
       or new.payment_reference is distinct from old.payment_reference
       or new.paid_at is distinct from old.paid_at
       or new.refund_status is distinct from old.refund_status
       or new.refund_amount is distinct from old.refund_amount
       or new.refunded_at is distinct from old.refunded_at then
      raise exception 'ticket order payment and pricing fields are managed by the payment service';
    end if;

    if new.quantity is distinct from old.quantity then
      raise exception 'ticket quantity cannot be changed; cancel and rebook instead';
    end if;

    if not is_customer and not is_manager then
      raise exception 'only the customer or a venue manager can change this order';
    end if;

    if new.status is distinct from old.status then
      if not (old.status = 'pending' and new.status = 'cancelled') then
        raise exception 'orders can only be cancelled while pending; refunds are handled by the payment service';
      end if;
    end if;
  end if;

  if new.status = 'cancelled' and new.cancelled_at is null then
    new.cancelled_at := now();
  end if;

  if old.status in ('pending', 'paid')
     and new.status in ('cancelled', 'refunded', 'failed') then
    perform private.mark_trusted_write('tickettypes:inventory');
    update public.ticket_types
       set quantity_sold = greatest(quantity_sold - old.quantity, 0)
     where id = old.ticket_type_id;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 13b. Scoped-token counter guards (businesses, offers, ticket_types)
--      Legacy 0002/0006/0009 guards call the compatibility shim, which now
--      returns true only for service_role. These re-issues in this file add
--      the missing scoped-token branch for radius-rated counters.
-- ============================================================================
create or replace function private.protect_business_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Legacy compatibility path: service_role maintenance is never blocked.
  if coalesce((select auth.role()), '') = 'service_role' then
    return new;
  end if;

  -- Scoped maintenance path: RADIUS's own rating refresh.
  if private.is_trusted_write('rating:businesses') then
    return new;
  end if;

  if new.created_by is distinct from old.created_by then
    raise exception 'businesses.created_by cannot be changed';
  end if;

  if new.is_verified is distinct from old.is_verified then
    raise exception 'business verification is managed by RADIUS';
  end if;

  if new.rating_avg is distinct from old.rating_avg
     or new.review_count is distinct from old.review_count then
    raise exception 'business rating fields are maintained from reviews';
  end if;

  return new;
end;
$$;

create or replace function private.protect_offer_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if coalesce((select auth.role()), '') <> 'service_role' then
      new.redemption_count := 0;
      new.created_by := (select auth.uid());
    end if;
    return new;
  end if;

  if coalesce((select auth.role()), '') = 'service_role' then
    return new;
  end if;

  if private.is_trusted_write('offers:counter') then
    return new;
  end if;

  if new.business_id is distinct from old.business_id then
    raise exception 'offers.business_id cannot be changed';
  end if;
  if new.created_by is distinct from old.created_by then
    raise exception 'offers.created_by cannot be changed';
  end if;
  if new.redemption_count is distinct from old.redemption_count then
    raise exception 'offer redemption counts are maintained by RADIUS';
  end if;

  return new;
end;
$$;

create or replace function private.protect_ticket_type_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if coalesce((select auth.role()), '') <> 'service_role' then
      new.quantity_sold := 0;
    end if;
    return new;
  end if;

  if coalesce((select auth.role()), '') = 'service_role' then
    return new;
  end if;

  if private.is_trusted_write('tickettypes:inventory') then
    return new;
  end if;

  if new.event_id is distinct from old.event_id then
    raise exception 'ticket_types.event_id cannot be changed';
  end if;

  if new.quantity_sold is distinct from old.quantity_sold then
    raise exception 'ticket inventory is maintained by ticket orders';
  end if;

  if new.quantity_total < old.quantity_sold then
    raise exception 'quantity_total cannot be lower than tickets already sold';
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 13. Recreated locked guards (see 13b above). The legacy shim
--      private.is_trusted_write() is retained for then-unreworked files
--      (0002/0005/0006/0007/0008/0009/0011/0012); no further callers are
--      introduced here.
-- ============================================================================
