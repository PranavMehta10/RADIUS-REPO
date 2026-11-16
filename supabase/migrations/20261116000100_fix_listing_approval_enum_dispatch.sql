-- ============================================================================
-- RADIUS — 16000100: fix generic trigger enum comparison (staging defect)
-- ============================================================================
-- The 15000300 trigger compared `new.status` (typed per table enum) against
-- literals valid for a different table's enum. PL/pgSQL eagerly evaluates
-- all terms of an boolean expression, so business-row updates raised
-- `invalid input value for enum public.business_status: "open"`.
-- Root cause: missing per-table type narrowing in a polymorphic trigger.
-- Fix: dispatch by tg_table_name to literal-typed comparisons only.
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

  v_scope := case tg_table_name
               when 'businesses'        then 'approval:businesses'
               when 'events'            then 'approval:events'
               when 'creator_campaigns' then 'approval:campaigns'
             end;

  if private.is_trusted_write(v_scope) then
    return new;
  end if;

  if new.approval_status is distinct from old.approval_status
     or new.review_note  is distinct from old.review_note
     or new.approved_at  is distinct from old.approved_at
     or new.approved_by  is distinct from old.approved_by then
    raise exception 'listing approval fields are managed by RADIUS review';
  end if;

  -- Per-table lifecycle pins. Narrow by tg_table_name before any
  -- literal-typed enum comparison is evaluated.
  if tg_table_name = 'events' then
    if new.status = 'published' and new.status is distinct from old.status
       and coalesce(new.approval_status, 'rejected') <> 'approved' then
      raise exception 'an event cannot be published before platform approval';
    end if;
  elsif tg_table_name = 'creator_campaigns' then
    if new.status = 'open' and new.status is distinct from old.status
       and coalesce(new.approval_status, 'rejected') <> 'approved' then
      raise exception 'a campaign cannot be opened before platform approval';
    end if;
  elsif tg_table_name = 'businesses' then
    if new.status = 'published' and new.status is distinct from old.status
       and coalesce(new.approval_status, 'rejected') <> 'approved' then
      raise exception 'a business cannot be published before platform approval';
    end if;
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
    elsif tg_table_name = 'events' and (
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
    elsif tg_table_name = 'creator_campaigns' and (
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
