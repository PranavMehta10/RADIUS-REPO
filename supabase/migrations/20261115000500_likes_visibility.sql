-- ============================================================================
-- RADIUS — 15000500: likes visibility (public rows, consent-gated identities)
-- ============================================================================
-- Drops the `using (true)` like reads. Anon sees presence/ordering only;
-- authenticated keeps identities (likes are engagement data).
-- Depends on: 20261115000300_listing_approval.sql (can_view_review / can_view_post)
-- ============================================================================

drop policy if exists review_likes_select_all on public.review_likes;
create policy review_likes_select_visible
  on public.review_likes for select to anon, authenticated
  using (private.can_view_review(review_id));

drop policy if exists post_likes_select_all on public.post_likes;
create policy post_likes_select_visible
  on public.post_likes for select to anon, authenticated
  using (private.can_view_post(post_id));

-- Kill PUBLIC inheritance for these objects (proven in Pass 4 by catalog check).
revoke all on public.review_likes from public;
revoke all on public.post_likes   from public;

-- Anon: exactly two columns. Identity columns are never granted to anon.
revoke all on public.review_likes from anon;
revoke all on public.post_likes   from anon;
grant select (review_id, created_at) on public.review_likes to anon;
grant select (post_id,   created_at) on public.post_likes   to anon;
-- authenticated: full SELECT retained (knows likers; policies gate rows).
