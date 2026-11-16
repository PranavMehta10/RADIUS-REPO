-- ============================================================================
-- RADIUS — 00010: personalisation — saved businesses and recently viewed
-- ============================================================================
-- Both tables are strictly private to the signed-in customer. A row may only
-- reference a published business, so unpublished venues cannot leak through a
-- customer's saved list.
-- ============================================================================

create table public.saved_businesses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint saved_businesses_user_business_key unique (user_id, business_id)
);

comment on table public.saved_businesses is
  'Private customer bookmark of a published business.';

create index saved_businesses_user_idx
  on public.saved_businesses (user_id, created_at desc);
create index saved_businesses_business_idx
  on public.saved_businesses (business_id);

create table public.recently_viewed (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  view_count integer not null default 1,
  last_viewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint recently_viewed_user_business_key unique (user_id, business_id),
  constraint recently_viewed_count_positive check (view_count > 0)
);

comment on table public.recently_viewed is
  'Private browsing history. Upsert last_viewed_at/view_count on each visit.';

create index recently_viewed_user_idx
  on public.recently_viewed (user_id, last_viewed_at desc);
create index recently_viewed_business_idx
  on public.recently_viewed (business_id);

-- Keep identity immutable and let the client only bump recency/count.
create or replace function private.protect_recently_viewed_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.business_id is distinct from old.business_id
     or new.created_at is distinct from old.created_at then
    raise exception 'recently viewed identity fields cannot be changed';
  end if;
  return new;
end;
$$;

create trigger recently_viewed_protect_write
  before update on public.recently_viewed
  for each row execute function private.protect_recently_viewed_write();

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.saved_businesses enable row level security;
alter table public.recently_viewed enable row level security;

create policy saved_businesses_select_own
  on public.saved_businesses for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy saved_businesses_insert_own
  on public.saved_businesses for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and private.is_business_public(business_id)
  );

create policy saved_businesses_delete_own
  on public.saved_businesses for delete
  to authenticated
  using (user_id = (select auth.uid()));

create policy recently_viewed_select_own
  on public.recently_viewed for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy recently_viewed_insert_own
  on public.recently_viewed for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and private.is_business_public(business_id)
  );

create policy recently_viewed_update_own
  on public.recently_viewed for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy recently_viewed_delete_own
  on public.recently_viewed for delete
  to authenticated
  using (user_id = (select auth.uid()));
