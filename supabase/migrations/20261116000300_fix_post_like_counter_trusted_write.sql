-- ============================================================================
-- RADIUS — 16000300: fix trusted post-like counter path
-- ============================================================================
-- Defect (runtime-confirmed on staging):
--   after `private.refresh_post_like_count` consumed the one-shot `postlikes:
--   posts` token, `private.protect_post_write()` fell through to the normal
--   author/moderator authorization checks, so any like from a user who was
--   not the post author or a venue manager raised exception
--   'only the author or a venue manager can change this post'.
--
-- Fix:
--   when the token IS consumed, this exact update statement is the counter
--   path. It is accepted only when:
--     * `like_count` and/or `comment_count` differ (the intended fields); AND
--     * NO other protected/authoring field changed (author_id, business_id,
--       author_type, created_at, published_at, caption, kind, tag,
--       music_label, status). All are validated or denied in this function.
--   If a non-counter field changed alongside a counter delta, the counter is
--   NOT trusted and the normal author/moderator gate applies.
--
-- Security preserved:
--   * Consumed token is one-shot and consumed once per statement (this is the
--     only statement produced by the likes refresh trigger).
--   * Non-counter changes by a non-author/non-manager are still rejected.
--   * Self-approving paths (authors approving posts, manager edits of words)
--     are unchanged.
-- ============================================================================

create or replace function private.protect_post_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted          boolean := coalesce((select auth.role()), '') = 'service_role';
  is_author        boolean;
  is_moderator     boolean;
  counter_delta    boolean;
  other_change     boolean;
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

  -- Private, non-counter identity fields stay pinned for everyone.
  if new.author_id is distinct from old.author_id
     or new.business_id is distinct from old.business_id
     or new.author_type is distinct from old.author_type
     or new.created_at is distinct from old.created_at then
    raise exception 'post author, venue and creation time cannot be changed';
  end if;

  -- Trusted maintenance path (e.g. service_role trusted bypass).
  if trusted then
    if new.status = 'approved' and new.published_at is null then
      new.published_at := now();
    elsif new.status <> 'approved' then
      new.published_at := null;
    end if;
    return new;
  end if;

  -- published_at is never changed by plain updates.
  if new.published_at is distinct from old.published_at then
    raise exception 'post engagement counters are maintained by RADIUS';
  end if;

  counter_delta := new.like_count is distinct from old.like_count
                   or new.comment_count is distinct from old.comment_count;

  other_change := new.caption is distinct from old.caption
                  or new.kind is distinct from old.kind
                  or new.tag is distinct from old.tag
                  or new.music_label is distinct from old.music_label
                  or new.status is distinct from old.status;

  -- Likes/comment-count one-shot token path.
  if counter_delta then
    if private.is_trusted_write('postlikes:posts') then
      if other_change then
        raise exception 'post engagement counters and other edits cannot be applied together';
      end if;
      return new;
    end if;
    raise exception 'post engagement counters are maintained by RADIUS';
  end if;

  if other_change then
    -- same wording as before: this path is reached for actual edits.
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
  end if;

  -- No material change at all: allow (e.g. parity update).
  return new;
end;
$$;
comment on function private.protect_post_write() is
  'Post write protection. Trusted counter maintenance via one-shot postlikes:posts token short-circuits here; authors/moderators edit and moderate per existing semantics; no UI broadening or RLS change.';
