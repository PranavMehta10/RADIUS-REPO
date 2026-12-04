-- ============================================================================
-- RADIUS — 15000400: post comments
-- ============================================================================
-- post_likes and post_saves already exist (20261113000800_social_feed.sql)
-- with the right unique constraints, owner-only write policies and the
-- like_count trigger, so this migration only adds the comments table and
-- keeps posts.comment_count accurate.

-- ---------------------------------------------------------------------------
-- post_comments — public comments on a post/reel
-- ---------------------------------------------------------------------------
create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  -- Derived by the database, never sent by the client: an insert can only be
  -- attributed to the caller, which the with-check policy below re-asserts.
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text text not null,
  author_name text not null,
  created_at timestamptz not null default now(),
  constraint post_comments_text_length check (char_length(text) between 1 and 500)
);

comment on table public.post_comments is
  'Comments on a post/reel. One row per comment; only the author may delete.';

create index if not exists post_comments_post_idx
  on public.post_comments (post_id, created_at);

alter table public.post_comments enable row level security;

-- Anyone who can see the post can read its comments.
drop policy if exists post_comments_select_visible on public.post_comments;
create policy post_comments_select_visible
  on public.post_comments for select to anon, authenticated
  using (true);

-- A signed-in user may only write rows attributed to their own id.
drop policy if exists post_comments_insert_own on public.post_comments;
create policy post_comments_insert_own
  on public.post_comments for insert to authenticated
  with check (auth.uid() = user_id);

-- Only the author may delete their comment.
drop policy if exists post_comments_delete_own on public.post_comments;
create policy post_comments_delete_own
  on public.post_comments for delete to authenticated
  using (auth.uid() = user_id);

grant select on public.post_comments to anon;
grant select, insert, delete on public.post_comments to authenticated;

-- ---------------------------------------------------------------------------
-- Keep posts.comment_count in sync with the comments table
-- ---------------------------------------------------------------------------
create or replace function private.refresh_post_comment_count()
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
  set comment_count = greatest(comment_count + delta, 0)
  where id = target_post;
  perform set_config('radius.internal_write', 'off', true);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists post_comments_refresh_count on public.post_comments;
create trigger post_comments_refresh_count
  after insert or delete on public.post_comments
  for each row execute function private.refresh_post_comment_count();
