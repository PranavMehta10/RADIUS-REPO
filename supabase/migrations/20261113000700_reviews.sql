-- ============================================================================
-- RADIUS — 00007: reviews
-- ============================================================================
-- Reviews are moderated content. A review linked to a completed/seated booking
-- is marked visit_verified by trigger; unverified reviews remain possible but
-- can never claim verification from the client. Only approved reviews are
-- public, and the business rating/review_count cache is maintained by trigger.
-- ============================================================================

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  rating smallint not null,
  title text,
  content text,
  favorite_dish text,
  visit_verified boolean not null default false,
  status public.content_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reviews_rating_range check (rating between 1 and 5),
  constraint reviews_title_length check (title is null or char_length(title) <= 120),
  constraint reviews_content_length check (
    content is null or char_length(content) between 1 and 4000
  ),
  constraint reviews_favorite_dish_length check (
    favorite_dish is null or char_length(favorite_dish) <= 120
  ),
  constraint reviews_has_body check (content is not null or title is not null)
);

comment on table public.reviews is
  'Customer review with rating, text and optional media. visit_verified is set by trigger from a completed booking.';

comment on column public.reviews.status is
  'Public visibility is limited to approved reviews; authors can see their own in every state.';

create index reviews_business_approved_idx
  on public.reviews (business_id, created_at desc)
  where status = 'approved';
create index reviews_author_idx on public.reviews (author_id, created_at desc);
create index reviews_status_idx on public.reviews (status);
create index reviews_rating_idx on public.reviews (business_id, rating);

-- One live review per customer per business, and at most one review per visit.
create unique index reviews_author_business_key
  on public.reviews (author_id, business_id)
  where status <> 'removed';
create unique index reviews_booking_key
  on public.reviews (booking_id)
  where booking_id is not null and status <> 'removed';

create trigger reviews_set_updated_at
  before update on public.reviews
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- review_media — storage paths and metadata, never raw bytes
-- ---------------------------------------------------------------------------
create table public.review_media (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.reviews (id) on delete cascade,
  media_type public.media_type not null,
  storage_path text not null,
  alt_text text,
  width integer,
  height integer,
  duration_seconds integer,
  file_size_bytes bigint,
  mime_type text,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint review_media_storage_path_length check (
    char_length(storage_path) between 1 and 500
  ),
  constraint review_media_dimensions check (
    (width is null or width > 0) and (height is null or height > 0)
  ),
  constraint review_media_duration check (
    duration_seconds is null or duration_seconds >= 0
  ),
  constraint review_media_file_size check (
    file_size_bytes is null or file_size_bytes >= 0
  ),
  constraint review_media_video_duration check (
    media_type <> 'video' or duration_seconds is not null
  ),
  constraint review_media_position_non_negative check (position >= 0)
);

comment on table public.review_media is
  'Photos/videos attached to a review. Only Supabase Storage paths and metadata are stored.';

create index review_media_review_idx on public.review_media (review_id, position);

-- ---------------------------------------------------------------------------
-- review_likes
-- ---------------------------------------------------------------------------
create table public.review_likes (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.reviews (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint review_likes_review_user_key unique (review_id, user_id)
);

comment on table public.review_likes is
  'One like per user per review. Like rows are public engagement data.';

create index review_likes_review_idx on public.review_likes (review_id);
create index review_likes_user_idx on public.review_likes (user_id);

-- ============================================================================
-- Verification and moderation guard
-- ============================================================================
create or replace function private.protect_review_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted boolean := private.is_trusted_write();
  booking_valid boolean := false;
  is_author boolean;
  is_moderator boolean;
begin
  if tg_op = 'INSERT' then
    if not trusted then
      new.status := 'pending';
      new.visit_verified := false;

      if not private.is_business_public(new.business_id) then
        raise exception 'reviews can only be written for published businesses';
      end if;
    end if;

    if new.booking_id is not null then
      select exists (
        select 1
        from public.bookings b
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

  -- UPDATE ----------------------------------------------------------------
  if new.business_id is distinct from old.business_id
     or new.author_id is distinct from old.author_id
     or new.booking_id is distinct from old.booking_id
     or new.created_at is distinct from old.created_at then
    raise exception 'review author, business and visit cannot be changed';
  end if;

  if not trusted and new.visit_verified is distinct from old.visit_verified then
    raise exception 'review verification is set by RADIUS from a completed booking';
  end if;

  if not trusted and old.status = 'removed' then
    raise exception 'this review has been removed';
  end if;

  is_author := old.author_id = (select auth.uid());
  is_moderator := private.is_business_member(
    old.business_id,
    array['owner', 'manager']::public.membership_role[]
  );

  if not is_author and not is_moderator then
    raise exception 'only the author can edit a review; business owners and managers moderate it';
  end if;

  -- A venue may moderate publication state, never rewrite the customer's words.
  if not is_author
     and (
       new.rating is distinct from old.rating
       or new.title is distinct from old.title
       or new.content is distinct from old.content
       or new.favorite_dish is distinct from old.favorite_dish
     ) then
    raise exception 'businesses can only change the publication state of a review';
  end if;

  if not trusted and new.status is distinct from old.status then
    if not is_moderator then
      raise exception 'only business owners and managers can moderate a review';
    end if;
  end if;

  -- Editing an approved review sends it back through moderation.
  if not trusted and is_author and not is_moderator and old.status = 'approved' then
    new.status := 'pending';
  end if;

  return new;
end;
$$;

create trigger reviews_protect_write
  before insert or update on public.reviews
  for each row execute function private.protect_review_write();

-- ---------------------------------------------------------------------------
-- Business rating cache
-- ---------------------------------------------------------------------------
create or replace function private.refresh_business_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_business uuid;
begin
  if tg_op = 'DELETE' then
    target_business := old.business_id;
  else
    target_business := new.business_id;
  end if;

  perform set_config('radius.internal_write', 'on', true);

  update public.businesses b
  set rating_avg = coalesce(stats.avg_rating, 0),
      review_count = coalesce(stats.review_count, 0)
  from (
    select
      round(avg(r.rating)::numeric, 2) as avg_rating,
      count(*)::integer as review_count
    from public.reviews r
    where r.business_id = target_business
      and r.status = 'approved'
  ) stats
  where b.id = target_business;

  perform set_config('radius.internal_write', 'off', true);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger reviews_refresh_business_rating
  after insert or update or delete on public.reviews
  for each row execute function private.refresh_business_rating();

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.reviews enable row level security;
alter table public.review_media enable row level security;
alter table public.review_likes enable row level security;

create policy reviews_select_public_own_or_business
  on public.reviews for select
  to anon, authenticated
  using (
    status = 'approved'
    or author_id = (select auth.uid())
    or private.is_business_member(business_id)
  );

create policy reviews_insert_own
  on public.reviews for insert
  to authenticated
  with check (
    author_id = (select auth.uid())
    and status = 'pending'
    and private.is_business_public(business_id)
  );

create policy reviews_update_author_or_moderator
  on public.reviews for update
  to authenticated
  using (
    author_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  )
  with check (
    author_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

create policy reviews_delete_author_or_manager
  on public.reviews for delete
  to authenticated
  using (
    author_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

create policy review_media_select_visible
  on public.review_media for select
  to anon, authenticated
  using (
    exists (
      select 1 from public.reviews r
      where r.id = review_id
    )
  );

create policy review_media_insert_author
  on public.review_media for insert
  to authenticated
  with check (
    exists (
      select 1 from public.reviews r
      where r.id = review_id
        and r.author_id = (select auth.uid())
        and r.status <> 'removed'
    )
  );

create policy review_media_update_author
  on public.review_media for update
  to authenticated
  using (
    exists (
      select 1 from public.reviews r
      where r.id = review_id
        and r.author_id = (select auth.uid())
        and r.status <> 'removed'
    )
  )
  with check (
    exists (
      select 1 from public.reviews r
      where r.id = review_id
        and r.author_id = (select auth.uid())
    )
  );

create policy review_media_delete_author
  on public.review_media for delete
  to authenticated
  using (
    exists (
      select 1 from public.reviews r
      where r.id = review_id
        and r.author_id = (select auth.uid())
    )
  );

create policy review_likes_select_all
  on public.review_likes for select
  to anon, authenticated
  using (true);

create policy review_likes_insert_own
  on public.review_likes for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy review_likes_delete_own
  on public.review_likes for delete
  to authenticated
  using (user_id = (select auth.uid()));
