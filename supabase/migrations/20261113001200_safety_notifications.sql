-- ============================================================================
-- RADIUS — 00012: safety and notifications
-- ============================================================================
-- Notifications are delivered by the platform (service_role). A customer can
-- read their own and mark them read; they cannot create notifications for
-- anyone or alter their content.
--
-- Reports are private to the reporter and the moderation team (service_role).
-- Blocks are private to the blocker; the app filters blocked users' content.
-- ============================================================================

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type public.notification_type not null,
  title text not null,
  body text,
  data jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_title_length check (char_length(title) between 1 and 160),
  constraint notifications_body_length check (
    body is null or char_length(body) <= 1000
  ),
  constraint notifications_data_object check (jsonb_typeof(data) = 'object'),
  constraint notifications_read_consistency check (
    (is_read = false and read_at is null)
    or (is_read = true and read_at is not null)
  )
);

comment on table public.notifications is
  'Per-user notification inbox. Inserted by service_role; the user may only mark rows read.';

create index notifications_user_idx
  on public.notifications (user_id, created_at desc);
create index notifications_unread_idx
  on public.notifications (user_id, created_at desc)
  where is_read = false;

-- ---------------------------------------------------------------------------
-- reports
-- ---------------------------------------------------------------------------
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  target_type public.report_target_type not null,
  target_id uuid not null,
  reason text not null,
  details text,
  status public.report_status not null default 'open',
  resolution_note text,
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reports_reason_length check (char_length(reason) between 3 and 200),
  constraint reports_details_length check (
    details is null or char_length(details) <= 2000
  ),
  constraint reports_resolution_note_length check (
    resolution_note is null or char_length(resolution_note) <= 1000
  ),
  constraint reports_resolution_consistency check (
    status in ('open', 'reviewing')
    or (resolved_at is not null)
  )
);

comment on table public.reports is
  'User report against a business, post, review, user, offer or event. Moderation is service_role only.';

create index reports_status_idx on public.reports (status, created_at);
create index reports_reporter_idx on public.reports (reporter_id, created_at desc);
create index reports_target_idx on public.reports (target_type, target_id);
create unique index reports_one_active_per_target_idx
  on public.reports (reporter_id, target_type, target_id)
  where status in ('open', 'reviewing');

create trigger reports_set_updated_at
  before update on public.reports
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- user_blocks
-- ---------------------------------------------------------------------------
create table public.user_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint user_blocks_blocker_blocked_key unique (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);

comment on table public.user_blocks is
  'Private block list. The app hides blocked users; blockers are never disclosed to the blocked user.';

create index user_blocks_blocker_idx on public.user_blocks (blocker_id);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);

-- ============================================================================
-- Write protection
-- ============================================================================
create or replace function private.protect_notification_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_trusted_write() then
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.type is distinct from old.type
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.data is distinct from old.data
     or new.created_at is distinct from old.created_at then
    raise exception 'notification content is managed by RADIUS';
  end if;

  if new.is_read then
    new.read_at := coalesce(old.read_at, now());
  else
    new.read_at := null;
  end if;

  return new;
end;
$$;

create trigger notifications_protect_write
  before update on public.notifications
  for each row execute function private.protect_notification_write();

create or replace function private.protect_report_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_trusted_write() then
      new.reporter_id := (select auth.uid());
      new.status := 'open';
      new.resolution_note := null;
      new.resolved_by := null;
      new.resolved_at := null;
    end if;
    return new;
  end if;

  if not private.is_trusted_write() then
    raise exception 'report moderation is managed by RADIUS';
  end if;

  return new;
end;
$$;

create trigger reports_protect_write
  before insert or update on public.reports
  for each row execute function private.protect_report_write();

create or replace function private.protect_user_block_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_trusted_write() then
    new.blocker_id := (select auth.uid());
  end if;
  return new;
end;
$$;

create trigger user_blocks_protect_write
  before insert on public.user_blocks
  for each row execute function private.protect_user_block_write();

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.notifications enable row level security;
alter table public.reports enable row level security;
alter table public.user_blocks enable row level security;

create policy notifications_select_own
  on public.notifications for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy notifications_update_own
  on public.notifications for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy notifications_delete_own
  on public.notifications for delete
  to authenticated
  using (user_id = (select auth.uid()));

create policy reports_select_own
  on public.reports for select
  to authenticated
  using (reporter_id = (select auth.uid()));

create policy reports_insert_own
  on public.reports for insert
  to authenticated
  with check (
    reporter_id = (select auth.uid())
    and status = 'open'
    and resolved_at is null
    and resolved_by is null
    and resolution_note is null
  );

create policy reports_delete_own_open
  on public.reports for delete
  to authenticated
  using (reporter_id = (select auth.uid()) and status = 'open');

create policy user_blocks_select_own
  on public.user_blocks for select
  to authenticated
  using (blocker_id = (select auth.uid()));

create policy user_blocks_insert_own
  on public.user_blocks for insert
  to authenticated
  with check (blocker_id = (select auth.uid()));

create policy user_blocks_delete_own
  on public.user_blocks for delete
  to authenticated
  using (blocker_id = (select auth.uid()));
