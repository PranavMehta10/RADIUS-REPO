-- ============================================================================
-- RADIUS — 15000500: derive the interaction owner in the database
-- ============================================================================
-- post_likes.user_id and post_saves.user_id are NOT NULL but had no default,
-- so the app had to send its own user id with every like/save. Deriving it
-- from the authenticated session instead means the client can only ever write
-- rows it owns, and the existing with-check policies keep enforcing that.

alter table public.post_likes
  alter column user_id set default auth.uid();

alter table public.post_saves
  alter column user_id set default auth.uid();
