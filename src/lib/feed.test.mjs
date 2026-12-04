import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FEED_PAGE_SIZE,
  FeedQueryError,
  feedItemFromRow,
  feedLocationIds,
  feedPageRange,
  feedReducer,
  fetchFeedPage,
  initialFeedState,
  videoMediaOf,
} from './feed.ts';

const NOW = new Date('2026-11-19T12:00:00.000Z');

// Mirrors the canonical tree seeded by 20261117000100_locations.sql.
const LOCATIONS = [
  { id: 'loc-india', kind: 'country', name: 'India', slug: 'india', path: 'india', parent_id: null, is_active: true },
  { id: 'loc-hr', kind: 'state', name: 'Haryana', slug: 'in-haryana', path: 'india/in-haryana', parent_id: 'loc-india', is_active: true },
  { id: 'loc-pkl', kind: 'city', name: 'Panchkula', slug: 'panchkula', path: 'india/in-haryana/panchkula', parent_id: 'loc-hr', is_active: true },
  { id: 'loc-pkl-8', kind: 'sector', name: 'Sector 8', slug: 'panchkula-sector-8', path: 'india/in-haryana/panchkula/panchkula-sector-8', parent_id: 'loc-pkl', is_active: true },
  { id: 'loc-pkl-16', kind: 'sector', name: 'Sector 16', slug: 'panchkula-sector-16', path: 'india/in-haryana/panchkula/panchkula-sector-16', parent_id: 'loc-pkl', is_active: true },
  { id: 'loc-chd-state', kind: 'state', name: 'Chandigarh', slug: 'in-chandigarh', path: 'india/in-chandigarh', parent_id: 'loc-india', is_active: true },
  { id: 'loc-chd', kind: 'city', name: 'Chandigarh', slug: 'chandigarh', path: 'india/in-chandigarh/chandigarh', parent_id: 'loc-chd-state', is_active: true },
  { id: 'loc-chd-8', kind: 'sector', name: 'Sector 8', slug: 'chandigarh-sector-8', path: 'india/in-chandigarh/chandigarh/chandigarh-sector-8', parent_id: 'loc-chd', is_active: true },
];

const ALL_AREAS = { id: 'all', label: 'All areas', area: 'All areas', city: 'All areas', lat: 0, lng: 0, kind: 'all' };
const PANCHKULA_8 = { id: 'panchkula-8', label: 'Sector 8', area: 'Sector 8, Panchkula', city: 'Panchkula', lat: 0, lng: 0, kind: 'locality' };
const CHANDIGARH_8 = { id: 'chd-8', label: 'Sector 8', area: 'Sector 8, Chandigarh', city: 'Chandigarh', lat: 0, lng: 0, kind: 'locality' };
const PANCHKULA_16 = { id: 'panchkula-16', label: 'Sector 16', area: 'Sector 16, Panchkula', city: 'Panchkula', lat: 0, lng: 0, kind: 'locality' };
const CHANDIGARH_CITY = { id: 'city-chd', label: 'Chandigarh', area: 'Chandigarh', city: 'Chandigarh', lat: 0, lng: 0, kind: 'city' };
const ELANTE = { id: 'elante', label: 'Elante Mall', area: 'Elante Mall, Chandigarh', city: 'Chandigarh', lat: 0, lng: 0, kind: 'landmark' };

function business(overrides) {
  return {
    id: 'business-1',
    name: 'The Terrace House',
    city: 'Panchkula',
    sector: 'Sector 16',
    locality: null,
    cuisine: 'Modern Continental',
    avg_cost_for_two: '1900.00',
    cover_path: null,
    status: 'published',
    approval_status: 'approved',
    location_id: 'loc-pkl-16',
    ...overrides,
  };
}

function media(overrides) {
  return {
    id: 'media-1',
    media_type: 'video',
    storage_path: 'fixtures/terrace-house/reel.mp4',
    alt_text: 'Terrace at golden hour',
    width: 360,
    height: 640,
    duration_seconds: 10,
    mime_type: 'video/mp4',
    position: 0,
    ...overrides,
  };
}

function post(overrides) {
  return {
    id: 'post-1',
    business_id: 'business-1',
    author_type: 'business',
    kind: 'video',
    caption: 'Golden hour on the terrace.',
    tag: 'New menu',
    music_label: 'Original audio',
    status: 'approved',
    like_count: 12,
    comment_count: 3,
    published_at: '2026-11-19T10:00:00.000Z',
    business: business(),
    post_media: [media()],
    ...overrides,
  };
}

function readColumn(row, column) {
  if (column === 'post_media.media_type') {
    return (row.post_media ?? []).map((entry) => String(entry.media_type));
  }
  if (column.includes('.')) {
    const [, nested] = column.split('.');
    return String(row.business?.[nested] ?? '');
  }
  return String(row[column] ?? '');
}

/** A tiny PostgREST-shaped stub that records the filters the query applied. */
function fakeClient({ posts = [], locations = LOCATIONS, error = null } = {}) {
  const calls = { posts: [], locations: [] };

  function query(table, rows) {
    const filters = [];
    let range = null;

    const builder = {
      select(columns) {
        calls[table].push({ op: 'select', columns });
        return builder;
      },
      eq(column, value) {
        filters.push((row) => {
          const actual = readColumn(row, column);
          return Array.isArray(actual) ? actual.includes(String(value)) : actual === String(value);
        });
        calls[table].push({ op: 'eq', column, value });
        return builder;
      },
      ilike(column, value) {
        filters.push((row) => readColumn(row, column).toLowerCase() === String(value).toLowerCase());
        calls[table].push({ op: 'ilike', column, value });
        return builder;
      },
      in(column, values) {
        filters.push((row) => values.includes(readColumn(row, column)));
        calls[table].push({ op: 'in', column, values });
        return builder;
      },
      or(expression) {
        calls[table].push({ op: 'or', expression });
        return builder;
      },
      not(column, operator, value) {
        if (operator === 'is' && value === null) {
          filters.push((row) => row[column] !== null && row[column] !== undefined);
        }
        calls[table].push({ op: 'not', column, operator, value });
        return builder;
      },
      lte(column, value) {
        filters.push((row) => Date.parse(row[column]) <= Date.parse(value));
        calls[table].push({ op: 'lte', column, value });
        return builder;
      },
      order(column, options) {
        calls[table].push({ op: 'order', column, options });
        return builder;
      },
      range(from, to) {
        range = [from, to];
        calls[table].push({ op: 'range', from, to });
        return builder;
      },
      then(resolve, reject) {
        if (error) {
          return Promise.resolve({ data: null, error }).then(resolve, reject);
        }
        const matched = rows.filter((row) => filters.every((filter) => filter(row)));
        const sliced = range ? matched.slice(range[0], range[1] + 1) : matched;
        return Promise.resolve({ data: sliced, error: null }).then(resolve, reject);
      },
    };

    return builder;
  }

  return {
    calls,
    from(table) {
      if (table === 'locations') return query('locations', locations);
      return query('posts', posts);
    },
  };
}

function load(client, place, overrides = {}) {
  return fetchFeedPage(client, { place, mode: 'foryou', page: 0, now: NOW, ...overrides });
}

const PKL8_POST = post({
  id: 'post-pkl-8',
  business_id: 'business-pkl-8',
  business: business({ id: 'business-pkl-8', city: 'Panchkula', sector: 'Sector 8', location_id: 'loc-pkl-8' }),
});

const CHD8_POST = post({
  id: 'post-chd-8',
  business_id: 'business-chd-8',
  business: business({ id: 'business-chd-8', city: 'Chandigarh', sector: 'Sector 8', location_id: 'loc-chd-8' }),
});

test('All areas requests the public feed with no location predicate', async () => {
  const client = fakeClient({ posts: [post()] });
  const page = await load(client, ALL_AREAS);

  assert.equal(page.items.length, 1);
  assert.equal(client.calls.locations.length, 0, 'All areas needs no location lookup');
  assert.equal(
    client.calls.posts.some((call) => call.op === 'in' && call.column === 'businesses.location_id'),
    false,
  );
});

test('a city selects its own canonical row plus its sectors', async () => {
  const client = fakeClient({ posts: [post(), CHD8_POST] });
  const page = await load(client, CHANDIGARH_CITY);

  const filter = client.calls.posts.find(
    (call) => call.op === 'in' && call.column === 'businesses.location_id',
  );
  assert.deepEqual(filter.values, ['loc-chd', 'loc-chd-8']);
  assert.deepEqual(page.items.map((item) => item.id), ['post-chd-8']);
});

test('a sector selects exactly that canonical row', async () => {
  const client = fakeClient({ posts: [post(), PKL8_POST, CHD8_POST] });
  const page = await load(client, PANCHKULA_8);

  const filter = client.calls.posts.find(
    (call) => call.op === 'in' && call.column === 'businesses.location_id',
  );
  assert.deepEqual(filter.values, ['loc-pkl-8']);
  assert.deepEqual(page.items.map((item) => item.id), ['post-pkl-8']);
});

test('identically named sectors in two cities never cross-match', async () => {
  const client = fakeClient({ posts: [PKL8_POST, CHD8_POST] });

  const pkl = await load(client, PANCHKULA_8);
  const chd = await load(client, CHANDIGARH_8);

  assert.deepEqual(pkl.items.map((item) => item.id), ['post-pkl-8']);
  assert.deepEqual(chd.items.map((item) => item.id), ['post-chd-8']);
  assert.deepEqual(feedLocationIds(PANCHKULA_8, LOCATIONS), ['loc-pkl-8']);
  assert.deepEqual(feedLocationIds(CHANDIGARH_8, LOCATIONS), ['loc-chd-8']);
});

test('All areas stays distinct from the current Sector 16 selection', async () => {
  const sector16 = post({ business: business({ location_id: 'loc-pkl-16' }) });
  const other = post({
    id: 'post-other',
    business_id: 'business-chd',
    business: business({ id: 'business-chd', city: 'Chandigarh', location_id: 'loc-chd' }),
  });
  const client = fakeClient({ posts: [sector16, other] });

  const all = await load(client, ALL_AREAS);
  const current = await load(client, PANCHKULA_16);

  assert.equal(all.items.length, 2);
  assert.deepEqual(current.items.map((item) => item.id), ['post-1']);
});

test('a selection with no canonical location returns an empty page, never All areas', async () => {
  const client = fakeClient({ posts: [post()] });
  const page = await load(client, ELANTE);

  assert.deepEqual(page.items, []);
  assert.equal(page.hasMore, false);
  assert.equal(client.calls.posts.length, 0);
  assert.deepEqual(feedLocationIds(ELANTE, LOCATIONS), []);
});

test('unpublished, removed and future-dated posts are excluded', async () => {
  const client = fakeClient({
    posts: [
      post({ id: 'post-pending', status: 'pending' }),
      post({ id: 'post-removed', status: 'removed' }),
      post({ id: 'post-future', published_at: '2026-12-01T10:00:00.000Z' }),
      post({ id: 'post-live' }),
    ],
  });

  const page = await load(client, ALL_AREAS);
  assert.deepEqual(page.items.map((item) => item.id), ['post-live']);

  assert.equal(feedItemFromRow({ ...post({ id: 'x' }), status: 'draft' }, NOW), null);
  assert.equal(feedItemFromRow({ ...post({ id: 'y' }), published_at: null }, NOW), null);
  assert.equal(feedItemFromRow({ ...post({ id: 'z' }), business_id: null }, NOW), null);
});

test('private, draft and unapproved businesses are excluded', async () => {
  const client = fakeClient({
    posts: [
      post({ id: 'post-draft-business', business: business({ status: 'draft' }) }),
      post({ id: 'post-unapproved', business: business({ approval_status: 'pending' }) }),
      post({ id: 'post-archived', business: business({ status: 'archived' }) }),
      post({ id: 'post-public' }),
    ],
  });

  const page = await load(client, ALL_AREAS);
  assert.deepEqual(page.items.map((item) => item.id), ['post-public']);

  const filters = client.calls.posts.filter((call) => call.op === 'eq');
  assert.ok(filters.some((call) => call.column === 'businesses.status' && call.value === 'published'));
  assert.ok(
    filters.some(
      (call) => call.column === 'businesses.approval_status' && call.value === 'approved',
    ),
  );
});

test('posts without a valid video attachment are excluded', async () => {
  const client = fakeClient({
    posts: [
      post({ id: 'post-photo-only', post_media: [media({ media_type: 'image' })] }),
      post({ id: 'post-empty', post_media: [] }),
      post({ id: 'post-blank-path', post_media: [media({ storage_path: '   ' })] }),
      post({ id: 'post-photo-kind', kind: 'photo' }),
      post({ id: 'post-video' }),
    ],
  });

  const page = await load(client, ALL_AREAS);
  assert.deepEqual(page.items.map((item) => item.id), ['post-video']);

  assert.equal(videoMediaOf([media({ media_type: 'image' })]), null);
  assert.equal(videoMediaOf(null), null);
  assert.equal(videoMediaOf([media({ position: 3 }), media({ id: 'video-2', position: 1 })]).id, 'video-2');
});

test('pagination requests ranges and reports hasMore without over-fetching', async () => {
  const posts = Array.from({ length: 5 }, (_, index) =>
    post({
      id: `post-${index}`,
      published_at: `2026-11-19T0${9 - index}:00:00.000Z`,
    }),
  );
  const client = fakeClient({ posts });

  const first = await fetchFeedPage(client, { place: ALL_AREAS, mode: 'foryou', page: 0, pageSize: 2, now: NOW });
  const second = await fetchFeedPage(client, { place: ALL_AREAS, mode: 'foryou', page: 1, pageSize: 2, now: NOW });
  const third = await fetchFeedPage(client, { place: ALL_AREAS, mode: 'foryou', page: 2, pageSize: 2, now: NOW });

  assert.deepEqual(first.items.map((item) => item.id), ['post-0', 'post-1']);
  assert.equal(first.hasMore, true);
  assert.deepEqual(second.items.map((item) => item.id), ['post-2', 'post-3']);
  assert.equal(second.hasMore, true);
  assert.equal(third.items.length, 1);
  assert.equal(third.hasMore, false);

  const ranges = client.calls.posts.filter((call) => call.op === 'range');
  assert.deepEqual(ranges, [
    { op: 'range', from: 0, to: 2 },
    { op: 'range', from: 2, to: 4 },
    { op: 'range', from: 4, to: 6 },
  ]);
  assert.deepEqual(feedPageRange(0), { from: 0, to: FEED_PAGE_SIZE });
});

test('loading, empty and error states are represented by the reducer', () => {
  let state = feedReducer(initialFeedState, { type: 'reset' });
  assert.equal(state.status, 'loading');

  state = feedReducer(state, { type: 'pageLoaded', items: [], page: 0, hasMore: false });
  assert.equal(state.status, 'empty');

  state = feedReducer(initialFeedState, {
    type: 'failed',
    message: 'Could not reach RADIUS.',
    page: 0,
  });
  assert.equal(state.status, 'error');
  assert.equal(state.error, 'Could not reach RADIUS.');
  assert.equal(state.failedPage, 0);

  state = feedReducer(state, { type: 'reset' });
  state = feedReducer(state, {
    type: 'pageLoaded',
    items: [feedItemFromRow(post(), NOW)],
    page: 0,
    hasMore: true,
  });
  assert.equal(state.status, 'ready');
  assert.equal(state.error, null);
  assert.equal(state.hasMore, true);

  state = feedReducer(state, { type: 'loadMoreStart' });
  assert.equal(state.loadingMore, true);

  state = feedReducer(state, { type: 'failed', message: 'Try again.', page: 1 });
  assert.equal(state.status, 'ready');
  assert.equal(state.items.length, 1);
  assert.equal(state.loadingMore, false);
  assert.equal(state.failedPage, 1);
});

test('a database error surfaces as a retryable feed error', async () => {
  const client = fakeClient({ error: { message: 'permission denied for table posts' } });
  await assert.rejects(() => load(client, ALL_AREAS), (error) => {
    assert.ok(error instanceof FeedQueryError);
    assert.doesNotMatch(error.message, /permission denied/);
    return true;
  });
});

test('a sector with no businesses returns an empty page without querying posts', async () => {
  const client = fakeClient({ posts: [post()], locations: LOCATIONS.filter((l) => l.id !== 'loc-pkl-8') });
  const page = await load(client, PANCHKULA_8);

  assert.deepEqual(page.items, []);
  assert.equal(page.hasMore, false);
  assert.equal(client.calls.posts.length, 0);
});

test('the reviews mode asks only for customer posts', async () => {
  const client = fakeClient({
    posts: [
      post({ id: 'post-venue', author_type: 'business' }),
      post({ id: 'post-customer', author_type: 'customer' }),
    ],
  });

  const page = await load(client, ALL_AREAS, { mode: 'reviews' });

  assert.deepEqual(page.items.map((item) => item.id), ['post-customer']);
  assert.ok(
    client.calls.posts.some(
      (call) => call.op === 'eq' && call.column === 'author_type' && call.value === 'customer',
    ),
  );
});

test('an inactive location is excluded from the canonical tree', () => {
  const inactive = LOCATIONS.map((row) =>
    row.id === 'loc-chd-8' ? { ...row, is_active: false } : row,
  );
  assert.deepEqual(feedLocationIds(CHANDIGARH_8, inactive), []);
  assert.deepEqual(feedLocationIds(CHANDIGARH_8, LOCATIONS.filter((r) => r.is_active)), ['loc-chd-8']);
});
