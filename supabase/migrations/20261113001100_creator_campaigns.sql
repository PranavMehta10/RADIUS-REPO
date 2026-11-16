-- ============================================================================
-- RADIUS — 00011: RADIUS Creator campaigns, applications, submissions, rewards
-- ============================================================================
-- Businesses fund campaigns with a fixed budget. Creators apply with their
-- existing RADIUS identity, submit content when accepted, and are paid from
-- that campaign budget.
--
-- Money rules:
--   * rewards are written by service_role only (no client insert/update policy);
--   * a reward must reference an application on the same campaign and creator;
--   * the sum of pending + approved + paid rewards can never exceed the
--     campaign budget_total;
--   * lowering a campaign budget below committed rewards is rejected.
-- ============================================================================

create table public.creator_campaigns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  slug text not null,
  title text not null,
  brief text,
  deliverables text,
  budget_total numeric(14, 2) not null,
  currency text not null default 'INR',
  status public.campaign_status not null default 'draft',
  max_creators smallint,
  applications_close_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  cover_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_campaigns_slug_format check (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 2 and 100
  ),
  constraint creator_campaigns_title_length check (char_length(title) between 1 and 160),
  constraint creator_campaigns_brief_length check (
    brief is null or char_length(brief) <= 4000
  ),
  constraint creator_campaigns_deliverables_length check (
    deliverables is null or char_length(deliverables) <= 4000
  ),
  constraint creator_campaigns_budget_positive check (budget_total > 0),
  constraint creator_campaigns_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint creator_campaigns_max_creators_positive check (
    max_creators is null or max_creators > 0
  ),
  constraint creator_campaigns_window_order check (
    ends_at is null or starts_at is null or ends_at > starts_at
  )
);

comment on table public.creator_campaigns is
  'Business-funded creator campaign with a fixed budget enforced against creator_rewards.';

create unique index creator_campaigns_slug_key
  on public.creator_campaigns (lower(slug));
create index creator_campaigns_open_idx
  on public.creator_campaigns (applications_close_at)
  where status = 'open';
create index creator_campaigns_business_idx
  on public.creator_campaigns (business_id, status);

create trigger creator_campaigns_set_updated_at
  before update on public.creator_campaigns
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- campaign_applications
-- ---------------------------------------------------------------------------
create table public.campaign_applications (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.creator_campaigns (id) on delete cascade,
  creator_id uuid not null references auth.users (id) on delete cascade,
  pitch text,
  portfolio_url text,
  status public.application_status not null default 'pending',
  applied_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint campaign_applications_campaign_creator_key unique (campaign_id, creator_id),
  constraint campaign_applications_pitch_length check (
    pitch is null or char_length(pitch) <= 2000
  ),
  constraint campaign_applications_portfolio_url_length check (
    portfolio_url is null or char_length(portfolio_url) <= 400
  )
);

comment on table public.campaign_applications is
  'One creator application per campaign per user.';

create index campaign_applications_campaign_idx
  on public.campaign_applications (campaign_id, status);
create index campaign_applications_creator_idx
  on public.campaign_applications (creator_id, applied_at desc);

create trigger campaign_applications_set_updated_at
  before update on public.campaign_applications
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- campaign_submissions
-- ---------------------------------------------------------------------------
create table public.campaign_submissions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.creator_campaigns (id) on delete cascade,
  application_id uuid not null references public.campaign_applications (id) on delete cascade,
  creator_id uuid not null references auth.users (id) on delete cascade,
  title text,
  caption text,
  content_url text,
  storage_path text,
  notes text,
  status public.submission_status not null default 'draft',
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint campaign_submissions_application_key unique (application_id),
  constraint campaign_submissions_title_length check (
    title is null or char_length(title) <= 160
  ),
  constraint campaign_submissions_caption_length check (
    caption is null or char_length(caption) <= 2200
  ),
  constraint campaign_submissions_content_url_length check (
    content_url is null or char_length(content_url) <= 500
  ),
  constraint campaign_submissions_storage_path_length check (
    storage_path is null or char_length(storage_path) between 1 and 500
  ),
  constraint campaign_submissions_notes_length check (
    notes is null or char_length(notes) <= 2000
  ),
  constraint campaign_submissions_has_content check (
    content_url is not null or storage_path is not null or caption is not null
  ),
  constraint campaign_submissions_submitted_timestamp check (
    status = 'draft' or submitted_at is not null
  )
);

comment on table public.campaign_submissions is
  'Content delivered for an accepted campaign application. Only paths/URLs are stored.';

create index campaign_submissions_campaign_idx
  on public.campaign_submissions (campaign_id, status);
create index campaign_submissions_creator_idx
  on public.campaign_submissions (creator_id, created_at desc);

create trigger campaign_submissions_set_updated_at
  before update on public.campaign_submissions
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- creator_rewards — service_role writes only
-- ---------------------------------------------------------------------------
create table public.creator_rewards (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.creator_campaigns (id) on delete cascade,
  application_id uuid not null references public.campaign_applications (id) on delete cascade,
  creator_id uuid not null references auth.users (id) on delete cascade,
  amount numeric(14, 2) not null,
  currency text not null default 'INR',
  status public.reward_status not null default 'pending',
  note text,
  approved_at timestamptz,
  paid_at timestamptz,
  payment_reference text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_rewards_amount_positive check (amount > 0),
  constraint creator_rewards_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint creator_rewards_note_length check (
    note is null or char_length(note) <= 1000
  )
);

comment on table public.creator_rewards is
  'Creator payout linked to a business-funded campaign. Writes are service_role only.';

comment on column public.creator_rewards.payment_reference is
  'Opaque payout reference. Never store bank/card credentials here.';

create index creator_rewards_campaign_idx
  on public.creator_rewards (campaign_id, status);
create index creator_rewards_creator_idx
  on public.creator_rewards (creator_id, created_at desc);

create trigger creator_rewards_set_updated_at
  before update on public.creator_rewards
  for each row execute function private.set_updated_at();

-- ============================================================================
-- Helpers
-- ============================================================================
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
      and (c.applications_close_at is null or c.applications_close_at > now())
      and private.is_business_public(c.business_id)
  );
$$;

comment on function private.is_campaign_open(uuid) is
  'True when the campaign is open for applications and its business is published.';

create or replace function private.is_campaign_participant(target_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_applications a
    where a.campaign_id = target_campaign_id
      and a.creator_id = (select auth.uid())
  ) or exists (
    select 1 from public.campaign_submissions s
    where s.campaign_id = target_campaign_id
      and s.creator_id = (select auth.uid())
  );
$$;

comment on function private.is_campaign_participant(uuid) is
  'True when the current user has applied to or submitted for the campaign.';

-- ============================================================================
-- Write protection
-- ============================================================================
create or replace function private.protect_campaign_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  committed numeric(14, 2);
begin
  if tg_op = 'INSERT' then
    if not private.is_trusted_write() then
      new.created_by := (select auth.uid());
    end if;
    return new;
  end if;

  if private.is_trusted_write() then
    return new;
  end if;

  if new.business_id is distinct from old.business_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'campaign owner and creation time cannot be changed';
  end if;

  if new.budget_total is distinct from old.budget_total
     or new.currency is distinct from old.currency then
    select coalesce(sum(r.amount), 0) into committed
    from public.creator_rewards r
    where r.campaign_id = old.id
      and r.status in ('pending', 'approved', 'paid');

    if committed > new.budget_total then
      raise exception 'campaign budget cannot be lower than committed rewards (%)', committed;
    end if;

    if new.currency is distinct from old.currency
       and exists (
         select 1 from public.creator_rewards r where r.campaign_id = old.id
       ) then
      raise exception 'campaign currency cannot change after rewards exist';
    end if;
  end if;

  return new;
end;
$$;

create trigger creator_campaigns_protect_write
  before insert or update on public.creator_campaigns
  for each row execute function private.protect_campaign_write();

-- Campaigns with creator history are archived/closed, never hard-deleted, so
-- applications, submissions and payouts cannot disappear.
create or replace function private.protect_campaign_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_trusted_write() then
    return old;
  end if;

  if exists (
    select 1 from public.campaign_applications a where a.campaign_id = old.id
  ) or exists (
    select 1 from public.creator_rewards r where r.campaign_id = old.id
  ) then
    raise exception 'campaigns with applications or rewards cannot be deleted; close or archive them instead';
  end if;

  return old;
end;
$$;

create trigger creator_campaigns_protect_delete
  before delete on public.creator_campaigns
  for each row execute function private.protect_campaign_delete();

create or replace function private.protect_campaign_application_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted boolean := private.is_trusted_write();
  campaign_row public.creator_campaigns%rowtype;
  accepted_count integer;
  is_creator boolean;
  is_manager boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.creator_id := (select auth.uid());
      new.status := 'pending';
      new.applied_at := now();
      new.reviewed_at := null;
      new.reviewed_by := null;
    end if;

    select * into campaign_row
    from public.creator_campaigns
    where id = new.campaign_id
    for update;

    if not found then
      raise exception 'campaign does not exist';
    end if;

    if not trusted and not private.is_campaign_open(new.campaign_id) then
      raise exception 'this campaign is not accepting applications';
    end if;

    return new;
  end if;

  -- UPDATE ----------------------------------------------------------------
  if new.campaign_id is distinct from old.campaign_id
     or new.creator_id is distinct from old.creator_id
     or new.created_at is distinct from old.created_at then
    raise exception 'application campaign, creator and creation time cannot be changed';
  end if;

  if trusted then
    return new;
  end if;

  if new.pitch is distinct from old.pitch
     or new.portfolio_url is distinct from old.portfolio_url then
    raise exception 'applications cannot be edited after they are sent';
  end if;

  is_creator := old.creator_id = (select auth.uid());
  is_manager := exists (
    select 1 from public.creator_campaigns c
    where c.id = old.campaign_id
      and private.is_business_member(
        c.business_id,
        array['owner', 'manager']::public.membership_role[]
      )
  );

  if not is_creator and not is_manager then
    raise exception 'only the creator or a campaign owner/manager can change this application';
  end if;

  if new.status is distinct from old.status then
    if is_creator and not is_manager then
      if not (old.status in ('pending', 'shortlisted') and new.status = 'withdrawn') then
        raise exception 'creators can only withdraw a pending or shortlisted application';
      end if;
    else
      if new.status not in ('shortlisted', 'accepted', 'rejected') then
        raise exception 'invalid application moderation status';
      end if;

      if new.status = 'accepted' and old.status <> 'accepted' then
        select * into campaign_row
        from public.creator_campaigns
        where id = old.campaign_id
        for update;

        if campaign_row.max_creators is not null then
          select count(*) into accepted_count
          from public.campaign_applications a
          where a.campaign_id = old.campaign_id
            and a.status = 'accepted'
            and a.id <> old.id;

          if accepted_count >= campaign_row.max_creators then
            raise exception 'this campaign has reached its creator limit';
          end if;
        end if;
      end if;

      new.reviewed_at := now();
      new.reviewed_by := (select auth.uid());
    end if;
  end if;

  return new;
end;
$$;

create trigger campaign_applications_protect_write
  before insert or update on public.campaign_applications
  for each row execute function private.protect_campaign_application_write();

create or replace function private.protect_campaign_submission_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted boolean := private.is_trusted_write();
  application_row public.campaign_applications%rowtype;
  is_creator boolean;
  is_manager boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.creator_id := (select auth.uid());
      new.status := 'draft';
      new.submitted_at := null;
      new.reviewed_at := null;
      new.reviewed_by := null;
    end if;

    select * into application_row
    from public.campaign_applications
    where id = new.application_id;

    if not found then
      raise exception 'campaign application does not exist';
    end if;

    if application_row.campaign_id <> new.campaign_id
       or application_row.creator_id <> new.creator_id then
      raise exception 'submission must match its accepted application';
    end if;

    if not trusted and application_row.status <> 'accepted' then
      raise exception 'only accepted creators can submit content';
    end if;

    return new;
  end if;

  -- UPDATE ----------------------------------------------------------------
  if new.campaign_id is distinct from old.campaign_id
     or new.application_id is distinct from old.application_id
     or new.creator_id is distinct from old.creator_id
     or new.created_at is distinct from old.created_at then
    raise exception 'submission campaign, application, creator and creation time cannot be changed';
  end if;

  if trusted then
    return new;
  end if;

  is_creator := old.creator_id = (select auth.uid());
  is_manager := exists (
    select 1 from public.creator_campaigns c
    where c.id = old.campaign_id
      and private.is_business_member(
        c.business_id,
        array['owner', 'manager']::public.membership_role[]
      )
  );

  if not is_creator and not is_manager then
    raise exception 'only the creator or a campaign owner/manager can change this submission';
  end if;

  if is_creator and not is_manager then
    if old.status not in ('draft', 'submitted') then
      raise exception 'this submission has already been moderated';
    end if;

    if new.status not in ('draft', 'submitted') then
      raise exception 'creators cannot approve their own submission';
    end if;

    if new.status = 'submitted' and new.submitted_at is null then
      new.submitted_at := now();
    end if;
  else
    if new.title is distinct from old.title
       or new.caption is distinct from old.caption
       or new.content_url is distinct from old.content_url
       or new.storage_path is distinct from old.storage_path
       or new.notes is distinct from old.notes then
      raise exception 'campaign managers can only change the review state of a submission';
    end if;

    if new.status not in ('approved', 'rejected') then
      raise exception 'campaign managers can approve or reject a submission';
    end if;

    if new.submitted_at is null then
      new.submitted_at := coalesce(old.submitted_at, now());
    end if;

    new.reviewed_at := now();
    new.reviewed_by := (select auth.uid());
  end if;

  return new;
end;
$$;

create trigger campaign_submissions_protect_write
  before insert or update on public.campaign_submissions
  for each row execute function private.protect_campaign_submission_write();

-- ---------------------------------------------------------------------------
-- Reward budget guard
-- ---------------------------------------------------------------------------
create or replace function private.enforce_reward_budget()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  campaign_row public.creator_campaigns%rowtype;
  application_row public.campaign_applications%rowtype;
  committed numeric(14, 2);
begin
  select * into campaign_row
  from public.creator_campaigns
  where id = new.campaign_id
  for update;

  if not found then
    raise exception 'reward campaign does not exist';
  end if;

  select * into application_row
  from public.campaign_applications
  where id = new.application_id;

  if not found then
    raise exception 'reward application does not exist';
  end if;

  if application_row.campaign_id <> new.campaign_id
     or application_row.creator_id <> new.creator_id then
    raise exception 'reward must match the application campaign and creator';
  end if;

  if new.currency is distinct from campaign_row.currency then
    raise exception 'reward currency must match the campaign currency';
  end if;

  if new.status in ('pending', 'approved', 'paid') then
    select coalesce(sum(r.amount), 0) into committed
    from public.creator_rewards r
    where r.campaign_id = new.campaign_id
      and r.status in ('pending', 'approved', 'paid')
      and r.id <> new.id;

    if committed + new.amount > campaign_row.budget_total then
      raise exception 'reward exceeds remaining campaign budget (% available)',
        campaign_row.budget_total - committed;
    end if;
  end if;

  if new.status = 'approved' and new.approved_at is null then
    new.approved_at := now();
  end if;

  if new.status = 'paid' and new.paid_at is null then
    new.paid_at := now();
    new.approved_at := coalesce(new.approved_at, now());
  end if;

  return new;
end;
$$;

create trigger creator_rewards_enforce_budget
  before insert or update on public.creator_rewards
  for each row execute function private.enforce_reward_budget();

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.creator_campaigns enable row level security;
alter table public.campaign_applications enable row level security;
alter table public.campaign_submissions enable row level security;
alter table public.creator_rewards enable row level security;

create policy creator_campaigns_select_public_member_or_participant
  on public.creator_campaigns for select
  to anon, authenticated
  using (
    (status = 'open' and private.is_business_public(business_id))
    or private.is_business_member(business_id)
    or private.is_campaign_participant(id)
  );

create policy creator_campaigns_insert_manager
  on public.creator_campaigns for insert
  to authenticated
  with check (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
    and created_by = (select auth.uid())
    and status in ('draft', 'open')
  );

create policy creator_campaigns_update_manager
  on public.creator_campaigns for update
  to authenticated
  using (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  )
  with check (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

create policy creator_campaigns_delete_manager
  on public.creator_campaigns for delete
  to authenticated
  using (
    private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

create policy campaign_applications_select_creator_or_business
  on public.campaign_applications for select
  to authenticated
  using (
    creator_id = (select auth.uid())
    or exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id
        and private.is_business_member(c.business_id)
    )
  );

create policy campaign_applications_insert_creator
  on public.campaign_applications for insert
  to authenticated
  with check (
    creator_id = (select auth.uid())
    and status = 'pending'
    and private.is_campaign_open(campaign_id)
  );

create policy campaign_applications_update_creator_or_business
  on public.campaign_applications for update
  to authenticated
  using (
    creator_id = (select auth.uid())
    or exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id
        and private.is_business_member(
          c.business_id,
          array['owner', 'manager']::public.membership_role[]
        )
    )
  )
  with check (
    creator_id = (select auth.uid())
    or exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id
        and private.is_business_member(
          c.business_id,
          array['owner', 'manager']::public.membership_role[]
        )
    )
  );

create policy campaign_submissions_select_creator_or_business
  on public.campaign_submissions for select
  to authenticated
  using (
    creator_id = (select auth.uid())
    or exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id
        and private.is_business_member(c.business_id)
    )
  );

create policy campaign_submissions_insert_creator
  on public.campaign_submissions for insert
  to authenticated
  with check (
    creator_id = (select auth.uid())
    and status = 'draft'
    and exists (
      select 1 from public.campaign_applications a
      where a.id = application_id
        and a.creator_id = (select auth.uid())
        and a.campaign_id = campaign_id
        and a.status = 'accepted'
    )
  );

create policy campaign_submissions_update_creator_or_business
  on public.campaign_submissions for update
  to authenticated
  using (
    creator_id = (select auth.uid())
    or exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id
        and private.is_business_member(
          c.business_id,
          array['owner', 'manager']::public.membership_role[]
        )
    )
  )
  with check (
    creator_id = (select auth.uid())
    or exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id
        and private.is_business_member(
          c.business_id,
          array['owner', 'manager']::public.membership_role[]
        )
    )
  );

create policy campaign_submissions_delete_creator
  on public.campaign_submissions for delete
  to authenticated
  using (creator_id = (select auth.uid()));

-- Rewards: read-only for the creator and the funding business.
-- There is deliberately no insert/update/delete policy: only service_role
-- (which bypasses RLS) may move money.
create policy creator_rewards_select_creator_or_business
  on public.creator_rewards for select
  to authenticated
  using (
    creator_id = (select auth.uid())
    or exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id
        and private.is_business_member(
          c.business_id,
          array['owner', 'manager']::public.membership_role[]
        )
    )
  );
