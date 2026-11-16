-- ============================================================================
-- RADIUS — 15000600: review deletion — author only; managers moderate, never delete
-- ============================================================================
drop policy if exists reviews_delete_author_or_manager on public.reviews;
create policy reviews_delete_author
  on public.reviews for delete to authenticated
  using (author_id = (select auth.uid()));
