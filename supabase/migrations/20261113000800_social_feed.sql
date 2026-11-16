-- ============================================================================
-- RADIUS — 00008: social feed — posts, media, likes and saves
-- ============================================================================
-- A post is written by one auth user. When the author is an active member of
-- the business the post is about, it is marked author_type = 'business';
-- otherwise it is a customer post. That distinction is set by trigger so a
-- client can never impersonate a venue.
--
-- Posts are moderated: clients can only submit pending content, approved
-- content is public (when the business is published), and a business's owners
-- and managers can approve/reject posts about their venue. Saves are private
-- bookmarks; likes are public engagement rows.
-- ============================================================================

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  author_type text not null default 'customer',
  kind public.post_kind not null default 'photo',
  caption text,
  tag text,
  music_label text,
  status public.content_status not null default 'pending',
  like_count integer not null default 0,
  comment_count integer not null default 0,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint posts_author_type_valid check (author_type in ('customer', 'business')),
  constraint posts_caption_length check (
    caption is null or char_length(caption) between 1 and 2200
  ),
  constraint posts_tag_length check (tag is null or char_length(tag) <= 60),
  constraint posts_music_label_length check (
    music_label is null or char_length(music_label) <= 120
  ),
  constraint posts_like_count_non_negative check (like_count >= 0),
  constraint posts_comment_count_non_negative check (comment_count >= 0),
  constraint posts_text_needs_caption check (kind <> 'text' or caption is not null),
  constraint posts_business_author_needs_business check (
    author_type <> 'business' or business_id is not null
  )
);

comment on table public.posts is
  'Social feed post. author_type is derived from business membership; only approved posts are public.';

comment on column public.posts.business_id is
  'The venue a post is about. Business-authored posts require an active membership.';

create index posts_feed_idx
  on public.posts (created_at desc)
  where status = 'approved';
create index posts_business_feed_idx
  on public.posts (business_id, created_at desc)
  where status = 'approved';
create index posts_author_idx on public.posts (author_id, created_at desc);
create index posts_status_idx on public.posts (status);
create index posts_kind_idx on public.posts (kind);

create trigger posts_set_updated_at
  before update on public.posts
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- post_media — Supabase Storage paths and metadata only
-- ---------------------------------------------------------------------------
create table public.post_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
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
  constraint post_media_storage_path_length check (
    char_length(storage_path) between 1 and 500
  ),
  constraint post_media_dimensions check (
    (width is null or width > 0) and (height is null or height > 0)
  ),
  constraint post_media_duration check (
    duration_seconds is null or duration_seconds >= 0
  ),
  constraint post_media_file_size check (
    file_size_bytes is null or file_size_bytes >= 0
  ),
  constraint post_media_video_duration check (
    media_type <> 'video' or duration_seconds is not null
  ),
  constraint post_media_position_non_negative check (position >= 0)
);

comment on table public.post_media is
  'Post images/videos. Only Storage paths and metadata are stored, never media bytes.';

create index post_media_post_idx on public.post_media (post_id, position);

-- ---------------------------------------------------------------------------
-- post_likes — public engagement
-- ---------------------------------------------------------------------------
create table public.post_likes (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint post_likes_post_user_key unique (post_id, user_id)
);

comment on table public.post_likes is
  'One like per user per post; like_count is maintained by trigger.';

create index post_likes_post_idx on public.post_likes (post_id);
create index post_likes_user_idx on public.post_likes (user_id);

-- ---------------------------------------------------------------------------
-- post_saves — private bookmarks
-- ---------------------------------------------------------------------------
create table public.post_saves (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint post_saves_post_user_key unique (post_id, user_id)
);

comment on table public.post_saves is
  'Private saved-post bookmark. Only the owner can read or change these rows.';

create index post_saves_user_idx on public.post_saves (user_id, created_at desc);

-- ============================================================================
-- Moderation guard
-- ============================================================================
create or replace function private.protect_post_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted boolean := private.is_trusted_write();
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

      -- Business authorship is derived, never claimed.
      new.author_type := case
        when new.business_id is not null
             and private.is_business_member(new.business_id)
          then 'business'
        else 'customer'
      end;

      if new.business_id is not null
         and not private.is_business_public(new.business_id)
         and not private.is_business_member(new.business_id) then
        raise exception 'posts can only reference a published business';
      end if;
    end if;
    return new;
  end if;

  -- UPDATE ----------------------------------------------------------------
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

  if new.like_count is distinct from old.like_count
     or new.comment_count is distinct from old.comment_count
     or new.published_at is distinct from old.published_at then
    raise exception 'post engagement counters are maintained by RADIUS';
  end if;

  is_author := old.author_id = (select auth.uid());
  is_moderator := old.business_id is not null
    and private.is_business_member(
      old.business_id,
      array['owner', 'manager']::public.membership_role[]
    );

  if not is_author and not is_moderator then
    raise exception 'only the author or a venue manager can change this post';
  end if;

  if is_author and not is_moderator then
    if new.status is distinct from old.status
       and new.status not in ('draft', 'pending') then
      raise exception 'authors cannot approve their own posts';
    end if;

    -- Editing an approved post sends it back through moderation.
    if old.status = 'approved' then
      new.status := 'pending';
      new.published_at := null;
    end if;
  else
    -- Moderators change publication state only, not the author's words.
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

create trigger posts_protect_write
  before insert or update on public.posts
  for each row execute function private.protect_post_write();

-- ---------------------------------------------------------------------------
-- Like counter
-- ---------------------------------------------------------------------------
create or replace function private.refresh_post_like_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_post uuid;
  delta integer;
begin
  if tg_op = 'INSERT' then
    target_post := new.post_id;
    delta := 1;
  else
    target_post := old.post_id;
    delta := -1;
  end if;

  perform set_config('radius.internal_write', 'on', true);
  update public.posts
  set like_count = greatest(like_count + delta, 0)
  where id = target_post;
  perform set_config('radius.internal_write', 'off', true);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger post_likes_refresh_count
  after insert or delete on public.post_likes
  for each row execute function private.refresh_post_like_count();

-- ============================================================================
-- Row level security
-- ============================================================================
alter table public.posts enable row level security;
alter table public.post_media enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_saves enable row level security;

create policy posts_select_public_own_or_venue
  on public.posts for select
  to anon, authenticated
  using (
    (
      status = 'approved'
      and (business_id is null or private.is_business_public(business_id))
    )
    or author_id = (select auth.uid())
    or private.is_business_member(business_id)
  );

create policy posts_insert_own
  on public.posts for insert
  to authenticated
  with check (
    author_id = (select auth.uid())
    and status in ('draft', 'pending')
    and like_count = 0
    and comment_count = 0
    and published_at is null
    and (
      business_id is null
      or private.is_business_public(business_id)
      or private.is_business_member(business_id)
    )
  );

create policy posts_update_author_or_moderator
  on public.posts for update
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

create policy posts_delete_author_or_manager
  on public.posts for delete
  to authenticated
  using (
    author_id = (select auth.uid())
    or private.is_business_member(
      business_id,
      array['owner', 'manager']::public.membership_role[]
    )
  );

-- post_media inherits visibility from its post. The subquery is itself
-- filtered by posts RLS, so media is never more visible than the post.
create policy post_media_select_visible
  on public.post_media for select
  to anon, authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));

create policy post_media_insert_author
  on public.post_media for insert
  to authenticated
  with check (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.author_id = (select auth.uid())
        and p.status <> 'removed'
    )
  );

create policy post_media_update_author
  on public.post_media for update
  to authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.author_id = (select auth.uid())
        and p.status <> 'removed'
    )
  )
  with check (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.author_id = (select auth.uid())
    )
  );

create policy post_media_delete_author
  on public.post_media for delete
  to authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.author_id = (select auth.uid())
    )
  );

create policy post_likes_select_all
  on public.post_likes for select
  to anon, authenticated
  using (true);

create policy post_likes_insert_own
  on public.post_likes for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.status = 'approved'
    )
  );

create policy post_likes_delete_own
  on public.post_likes for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- Saves are strictly private.
create policy post_saves_select_own
  on public.post_saves for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy post_saves_insert_own
  on public.post_saves for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.status = 'approved'
    )
  );

create policy post_saves_delete_own
  on public.post_saves for delete
  to authenticated
  using (user_id = (select auth.uid()));
