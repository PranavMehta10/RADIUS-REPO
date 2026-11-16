-- ============================================================================
-- RADIUS — seed data
-- ============================================================================
-- Only platform-curated categories are seeded. No businesses, customers,
-- reviews, bookings or any other invented content is inserted: real venue and
-- customer rows must be created through the application or the Supabase
-- dashboard.
--
-- Safe to re-run: rows are inserted only when the slug does not exist yet.
-- ============================================================================

insert into public.categories (slug, name, description, icon, position, is_active)
select
  v.slug,
  v.name,
  v.description,
  v.icon,
  v.position,
  true
from (values
  ('restaurants',  'Restaurants',   'Dining rooms, tasting menus and neighbourhood favourites', 'utensils',  1),
  ('cafes',        'Cafes',         'Coffee, bakeries and all-day breakfast spots',             'coffee',    2),
  ('bakeries',     'Bakeries',      'Fresh bread, pastries and dessert counters',               'croissant', 3),
  ('bars',         'Bars',          'Cocktail rooms, taverns and late-night pours',             'wine',      4),
  ('concerts',     'Concerts',      'Live music, gigs and listening rooms',                     'music',     5),
  ('comedy',       'Comedy',        'Stand-up nights, open mics and comedy clubs',              'mic',       6),
  ('movies',       'Movies',        'Cinemas, screenings and film clubs',                      'film',      7),
  ('sports',       'Sports',        'Matches, screenings and active sessions',                  'trophy',    8),
  ('activities',   'Activities',    'Experiences, games and things to do',                      'compass',   9),
  ('workshops',    'Workshops',     'Classes, tastings and hands-on sessions',                  'palette',  10),
  ('entertainment','Entertainment', 'Shows, performances and cultural nights',                  'sparkles', 11),
  ('shopping',     'Shopping',      'Markets, concept stores and boutiques',                    'bag',      12)
) as v (slug, name, description, icon, position)
where not exists (
  select 1 from public.categories c where lower(c.slug) = v.slug
);
