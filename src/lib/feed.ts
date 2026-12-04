import type { SupabaseClient } from '@supabase/supabase-js';

import type { Place } from '@/types';

/**
 * Read-only restaurant Feed query for RADIUS staging/production data.
 *
 * Reads only committed schema objects:
 *   posts, post_media, businesses, locations
 * (see supabase/migrations/20261113000800_social_feed.sql,
 *  20261113000200_accounts_permissions.sql, 20261117000100_locations.sql,
 *  20261117000200_businesses_location_id.sql and
 *  20261119000100_storage_media_buckets.sql).
 *
 * Public eligibility is enforced twice:
 *   1. the query asks only for approved video posts of published, approved
 *      businesses whose `published_at` has passed, and
 *   2. the row mapper rejects anything that does not match those rules.
 * Row level security remains the final authority; this module only ever uses
 * the publishable-key client.
 *
 * Location filtering uses the canonical hierarchy, not labels:
 * `public.locations` owns the tree and `businesses.location_id` is the FK.
 *   - All areas  → no location predicate (truly unfiltered).
 *   - City       → the city row plus its descendants (its sectors).
 *   - Sector     → exactly that sector row, never a sibling city's sector
 *                  with the same name, and never a city-wide fallback.
 *   - A selection that cannot be resolved to an active location returns an
 *     empty page instead of silently widening to everything.
 *
 * Media lives in the PRIVATE `post-media` bucket, so the client signs object
 * paths (`useFeed`) rather than using public URLs.
 *
 * This module has no React/Expo/React Native imports so the query rules can be
 * tested with Node's test runner.
 */

export const FEED_PAGE_SIZE = 6;

/** Private bucket documented in `supabase/README.md` and created by migration. */
export const POST_MEDIA_BUCKET = 'post-media';

/** Signed media URLs are short-lived; the client re-signs on every fetch. */
export const SIGNED_URL_TTL_SECONDS = 60 * 60;

export type FeedMode = 'foryou' | 'reviews';

export interface FeedLocationRow {
  id: string;
  kind: string;
  name: string;
  slug: string;
  path: string;
  parent_id: string | null;
  /** Optional so an injected tree can be fully trusted or filtered again. */
  is_active?: boolean;
}

export interface FeedBusinessRow {
  id: string;
  name: string;
  city: string;
  sector?: string | null;
  locality?: string | null;
  cuisine?: string | null;
  avg_cost_for_two?: number | string | null;
  cover_path?: string | null;
  status?: string;
  approval_status?: string;
}

export interface FeedMediaRow {
  id: string;
  media_type: string;
  storage_path: string;
  alt_text?: string | null;
  width?: number | null;
  height?: number | null;
  duration_seconds?: number | null;
  mime_type?: string | null;
  position?: number | null;
}

export interface FeedPostRow {
  id: string;
  business_id: string | null;
  author_type: string;
  kind: string;
  caption: string | null;
  tag: string | null;
  music_label: string | null;
  status: string;
  like_count: number | null;
  comment_count: number | null;
  published_at: string | null;
  business: FeedBusinessRow | FeedBusinessRow[] | null;
  post_media: FeedMediaRow[] | null;
}

/** A single reel after validation, with the venue fields the Feed shows. */
export interface FeedItem {
  id: string;
  businessId: string;
  businessName: string;
  businessNeighborhood: string;
  businessCuisine: string;
  businessCostForTwo: number | null;
  businessCoverPath: string | null;
  authorType: 'business' | 'customer';
  authorName: string;
  caption: string;
  tag: string | null;
  musicLabel: string | null;
  likeCount: number;
  commentCount: number;
  publishedAt: string;
  createdAt: string;
  videoPath: string;
  videoWidth: number | null;
  videoHeight: number | null;
  videoDurationSeconds: number | null;
  videoAltText: string | null;
}

export interface FeedPage {
  items: FeedItem[];
  page: number;
  hasMore: boolean;
}

/** The columns the Feed reads; nothing else is requested. */
export const FEED_SELECT = [
  'id',
  'business_id',
  'author_type',
  'kind',
  'caption',
  'tag',
  'music_label',
  'status',
  'like_count',
  'comment_count',
  'published_at',
  'business:businesses!inner(id,name,city,sector,locality,cuisine,avg_cost_for_two,cover_path,status,approval_status)',
  'post_media!inner(id,media_type,storage_path,alt_text,width,height,duration_seconds,mime_type,position)',
].join(',');

export const FEED_LOCATION_SELECT = 'id,kind,name,slug,path,parent_id';

export class FeedQueryError extends Error {
  code = 'feed_query_failed';

  constructor(message: string) {
    super(message);
    this.name = 'FeedQueryError';
  }
}

/** A message that is safe to render: no server internals, no credentials. */
export function feedErrorMessage(error: unknown): string {
  const raw = (error as { message?: unknown } | null)?.message;
  const text = typeof raw === 'string' ? raw.toLowerCase() : '';

  if (
    text.includes('failed to fetch') ||
    text.includes('network request failed') ||
    text.includes('networkerror') ||
    text.includes('fetch failed')
  ) {
    return 'Could not reach RADIUS. Check your internet connection and try again.';
  }

  return 'The feed could not be loaded. Please try again.';
}

/** Inclusive PostgREST range for one page (one extra row signals `hasMore`). */
export function feedPageRange(page: number, pageSize: number = FEED_PAGE_SIZE): {
  from: number;
  to: number;
} {
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 0;
  const safeSize = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : FEED_PAGE_SIZE;
  const from = safePage * safeSize;
  return { from, to: from + safeSize };
}

function sameName(left: string | null | undefined, right: string | null | undefined): boolean {
  return (left ?? '').trim().toLowerCase() === (right ?? '').trim().toLowerCase();
}

/**
 * Resolves an app place onto canonical location ids.
 *
 * Returns `null` for All areas (no filter at all) and an empty array when the
 * selection has no active canonical location — an empty Feed, never a
 * city-wide or All-areas fallback.
 */
export function feedLocationIds(place: Place, locations: FeedLocationRow[]): string[] | null {
  if (place.kind === 'all') return null;

  const active = locations.filter((row) => row.is_active !== false);
  const cityRow = active.find(
    (row) => row.kind === 'city' && sameName(row.name, place.city),
  );
  if (!cityRow) return [];

  if (place.kind === 'city') {
    const ids = new Set<string>([cityRow.id]);
    for (const row of active) {
      if (row.parent_id === cityRow.id || row.path.startsWith(`${cityRow.path}/`)) {
        ids.add(row.id);
      }
    }
    return [...ids];
  }

  // Sectors and localities are matched by name inside the selected city only,
  // so an identical label in another city can never be selected here.
  const target = active.find(
    (row) =>
      (row.kind === 'sector' || row.kind === 'locality') &&
      row.parent_id === cityRow.id &&
      sameName(row.name, place.label),
  );

  return target ? [target.id] : [];
}

function firstRow<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value.length > 0 ? value[0] : null;
  return value ?? null;
}

function numberOf(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** The first usable video attachment, ordered by the schema's `position`. */
export function videoMediaOf(media: FeedMediaRow[] | null | undefined): FeedMediaRow | null {
  if (!Array.isArray(media)) return null;

  const videos = media
    .filter(
      (entry) =>
        entry &&
        entry.media_type === 'video' &&
        typeof entry.storage_path === 'string' &&
        entry.storage_path.trim().length > 0,
    )
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

  return videos[0] ?? null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Short relative label used by the existing reel footer. */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';

  const minutes = Math.floor((now.getTime() - then) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;

  const date = new Date(then);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/**
 * Validates one embedded post row and turns it into a Feed item.
 * Returns null for anything that is not publicly displayable.
 */
export function feedItemFromRow(row: FeedPostRow | null | undefined, now: Date = new Date()): FeedItem | null {
  if (!row || row.status !== 'approved' || row.kind !== 'video') return null;
  if (!row.published_at || !row.business_id) return null;

  const publishedAt = Date.parse(row.published_at);
  if (Number.isNaN(publishedAt) || publishedAt > now.getTime()) return null;

  const business = firstRow(row.business);
  if (!business || !business.id) return null;
  // Public visibility: a published listing that platform review approved.
  if (business.status !== 'published' || business.approval_status !== 'approved') return null;
  if (!business.name?.trim()) return null;

  const video = videoMediaOf(row.post_media);
  if (!video) return null;

  const authorType = row.author_type === 'business' ? 'business' : 'customer';

  return {
    id: row.id,
    businessId: business.id,
    businessName: business.name.trim(),
    businessNeighborhood: (business.sector || business.locality || business.city || '').trim(),
    businessCuisine: (business.cuisine ?? '').trim() || 'Restaurant',
    businessCostForTwo: numberOf(business.avg_cost_for_two),
    businessCoverPath: business.cover_path?.trim() || null,
    authorType,
    // Attribution consent defaults to false in the schema and no author
    // snapshot columns exist, so public posts are not paired with a profile.
    authorName: authorType === 'business' ? business.name.trim() : 'RADIUS member',
    caption: (row.caption ?? '').trim(),
    tag: row.tag?.trim() || null,
    musicLabel: row.music_label?.trim() || null,
    likeCount: Math.max(numberOf(row.like_count) ?? 0, 0),
    commentCount: Math.max(numberOf(row.comment_count) ?? 0, 0),
    publishedAt: row.published_at,
    createdAt: relativeTime(row.published_at, now),
    videoPath: video.storage_path.trim(),
    videoWidth: numberOf(video.width),
    videoHeight: numberOf(video.height),
    videoDurationSeconds: numberOf(video.duration_seconds),
    videoAltText: video.alt_text?.trim() || null,
  };
}

function appliedFilter<T>(
  result: { data: T[] | null; error: { message?: string | null } | null },
  fallback: string,
): T[] {
  if (result.error) {
    throw new FeedQueryError(fallback);
  }
  return result.data ?? [];
}

export interface FeedQueryOptions {
  place: Place;
  mode: FeedMode;
  page: number;
  pageSize?: number;
  /** Injectable clock so publication and relative-time rules are testable. */
  now?: Date;
  /** Canonical locations, when the caller already holds them. */
  locations?: FeedLocationRow[];
}

/** Loads the active canonical location tree (18 rows on staging). */
export async function fetchFeedLocations(client: SupabaseClient): Promise<FeedLocationRow[]> {
  const result = await client
    .from('locations')
    .select(FEED_LOCATION_SELECT)
    .eq('is_active', true)
    .order('path', { ascending: true });

  return appliedFilter(
    result as unknown as { data: FeedLocationRow[] | null; error: { message?: string } | null },
    'Locations could not be loaded.',
  );
}

/**
 * Loads one page of the public restaurant Feed.
 * See the module comment for the location rules.
 */
export async function fetchFeedPage(
  client: SupabaseClient,
  options: FeedQueryOptions,
): Promise<FeedPage> {
  const { place, mode, page } = options;
  const pageSize = options.pageSize ?? FEED_PAGE_SIZE;
  const now = options.now ?? new Date();
  const { from, to } = feedPageRange(page, pageSize);

  // All areas is genuinely unfiltered, so it does not even read the tree.
  const locations =
    place.kind === 'all'
      ? []
      : options.locations ?? (await fetchFeedLocations(client));
  const locationIds = feedLocationIds(place, locations);

  if (locationIds && locationIds.length === 0) {
    // Unresolvable selection: an empty page, never a wider feed.
    return { items: [], page: Math.max(page, 0), hasMore: false };
  }

  let query = client
    .from('posts')
    .select(FEED_SELECT)
    .eq('status', 'approved')
    .eq('kind', 'video')
    .not('published_at', 'is', null)
    .lte('published_at', now.toISOString())
    .not('business_id', 'is', null)
    .eq('businesses.status', 'published')
    .eq('businesses.approval_status', 'approved')
    .eq('post_media.media_type', 'video');

  if (mode === 'reviews') query = query.eq('author_type', 'customer');
  if (locationIds) query = query.in('businesses.location_id', locationIds);

  const pageResult = await query
    .order('published_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to);

  const rows = appliedFilter(
    pageResult as unknown as { data: FeedPostRow[] | null; error: { message?: string } | null },
    'The feed could not be loaded.',
  );

  const items: FeedItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const item = feedItemFromRow(row, now);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }

  return {
    items: items.slice(0, pageSize),
    page: Math.max(page, 0),
    hasMore: rows.length > pageSize,
  };
}

// ---------------------------------------------------------------------------
// Feed screen state (loading / empty / error / pagination)
// ---------------------------------------------------------------------------

export type FeedStatus = 'loading' | 'ready' | 'empty' | 'error';

export interface FeedState {
  status: FeedStatus;
  items: FeedItem[];
  /** Signed media URLs keyed by storage path (private bucket). */
  mediaUrls: Record<string, string>;
  /** Index of the last successfully loaded page. */
  page: number;
  hasMore: boolean;
  loadingMore: boolean;
  error: string | null;
  /** Page that failed, so retry can resume instead of restarting. */
  failedPage: number | null;
}

export const initialFeedState: FeedState = {
  status: 'loading',
  items: [],
  mediaUrls: {},
  page: 0,
  hasMore: false,
  loadingMore: false,
  error: null,
  failedPage: null,
};

export type FeedAction =
  | { type: 'reset' }
  | {
      type: 'pageLoaded';
      items: FeedItem[];
      page: number;
      hasMore: boolean;
      mediaUrls?: Record<string, string>;
    }
  | { type: 'loadMoreStart' }
  | { type: 'failed'; message: string; page: number };

export function feedReducer(state: FeedState, action: FeedAction): FeedState {
  switch (action.type) {
    case 'reset':
      return { ...initialFeedState };

    case 'loadMoreStart':
      return { ...state, loadingMore: true, error: null, failedPage: null };

    case 'pageLoaded': {
      const merged =
        action.page === 0 ? action.items : [...state.items, ...action.items];
      const seen = new Set<string>();
      const items = merged.filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });

      const incomingUrls = action.mediaUrls ?? {};
      return {
        status: items.length === 0 ? 'empty' : 'ready',
        items,
        mediaUrls:
          action.page === 0 ? incomingUrls : { ...state.mediaUrls, ...incomingUrls },
        page: action.page,
        hasMore: action.hasMore,
        loadingMore: false,
        error: null,
        failedPage: null,
      };
    }

    case 'failed':
      return {
        ...state,
        // A failed refresh with results already on screen keeps them visible.
        status: state.items.length === 0 ? 'error' : 'ready',
        loadingMore: false,
        error: action.message,
        failedPage: action.page,
      };

    default:
      return state;
  }
}
