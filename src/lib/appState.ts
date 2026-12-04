import type { AppPreferences, Booking, BusinessAccount, Review, UserProfile } from '@/types';

/**
 * Storage keys for the two very different kinds of local state:
 *
 *   * `SHARED_STORAGE_KEY` is device-level only: the chosen browsing location and
 *     UI preferences. Nothing that identifies an account may be stored there.
 *   * `privateStorageKey(userId)` is a per-account cache. Bookings, reviews,
 *     likes, saves, the demo business account and loyalty must never cross
 *     accounts, so they live under the authenticated user's id.
 */
export const SHARED_STORAGE_KEY = '@radius/app-state/v1';
export const PRIVATE_STORAGE_KEY_PREFIX = '@radius/app-state/v1/private/';

export type LoyaltySnapshot = Pick<UserProfile, 'tier' | 'points' | 'nextTierPoints'>;

export interface PrivateState {
  bookings: Booking[];
  savedBusinessIds: string[];
  recentlyViewedIds: string[];
  likedPostIds: string[];
  savedPostIds: string[];
  likedReviewIds: string[];
  commentedPostIds: string[];
  reviews: Review[];
  businessAccount: BusinessAccount;
  loyalty: LoyaltySnapshot;
}

export interface SharedState {
  locationId: string;
  preferences: AppPreferences;
}

export function privateStorageKey(userId: string) {
  return `${PRIVATE_STORAGE_KEY_PREFIX}${userId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function idList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function clonePrivateState(state: PrivateState): PrivateState {
  return {
    bookings: [...state.bookings],
    savedBusinessIds: [...state.savedBusinessIds],
    recentlyViewedIds: [...state.recentlyViewedIds],
    likedPostIds: [...state.likedPostIds],
    savedPostIds: [...state.savedPostIds],
    likedReviewIds: [...state.likedReviewIds],
    commentedPostIds: [...state.commentedPostIds],
    reviews: [...state.reviews],
    businessAccount: { ...state.businessAccount },
    loyalty: { ...state.loyalty },
  };
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Read one account's private cache. Malformed or older blobs fall back to the
 * supplied defaults, which must belong to the signed-out demo state — never to
 * another account.
 */
export function readPrivateState(raw: string | null, defaults: PrivateState): PrivateState {
  if (!raw) return clonePrivateState(defaults);

  try {
    const stored: unknown = JSON.parse(raw);
    if (!isRecord(stored)) return clonePrivateState(defaults);

    const business = stored.businessAccount;
    const loyalty = stored.loyalty;

    return {
      bookings: Array.isArray(stored.bookings) ? (stored.bookings as Booking[]) : [...defaults.bookings],
      savedBusinessIds: idList(stored.savedBusinessIds),
      recentlyViewedIds: idList(stored.recentlyViewedIds),
      likedPostIds: idList(stored.likedPostIds),
      savedPostIds: idList(stored.savedPostIds),
      likedReviewIds: idList(stored.likedReviewIds),
      commentedPostIds: idList(stored.commentedPostIds),
      reviews: Array.isArray(stored.reviews) ? (stored.reviews as Review[]) : [...defaults.reviews],
      businessAccount: isRecord(business)
        ? { ...defaults.businessAccount, ...(business as Partial<BusinessAccount>) }
        : { ...defaults.businessAccount },
      loyalty: isRecord(loyalty)
        ? {
            tier: typeof loyalty.tier === 'string' ? loyalty.tier : defaults.loyalty.tier,
            points: numberOr(loyalty.points, defaults.loyalty.points),
            nextTierPoints: numberOr(loyalty.nextTierPoints, defaults.loyalty.nextTierPoints),
          }
        : { ...defaults.loyalty },
    };
  } catch {
    return clonePrivateState(defaults);
  }
}

export function serializePrivateState(state: PrivateState): string {
  return JSON.stringify(state);
}

function readPreferences(value: unknown, defaults: AppPreferences): AppPreferences {
  if (!isRecord(value)) return { ...defaults };

  const next = { ...defaults };
  (Object.keys(defaults) as (keyof AppPreferences)[]).forEach((key) => {
    const stored = value[key];
    if (typeof stored === 'boolean') next[key] = stored;
  });
  return next;
}

/**
 * Read device-level state. Legacy blobs from older builds also contained a
 * `profile` and a `businessAccount`; those are deliberately ignored here so a
 * previous account's identity cannot be restored before the session is known.
 */
export function readSharedState(raw: string | null, defaults: SharedState): SharedState {
  if (!raw) return { locationId: defaults.locationId, preferences: { ...defaults.preferences } };

  try {
    const stored: unknown = JSON.parse(raw);
    if (!isRecord(stored)) {
      return { locationId: defaults.locationId, preferences: { ...defaults.preferences } };
    }

    return {
      locationId: typeof stored.locationId === 'string' ? stored.locationId : defaults.locationId,
      preferences: readPreferences(stored.preferences, defaults.preferences),
    };
  } catch {
    return { locationId: defaults.locationId, preferences: { ...defaults.preferences } };
  }
}

/** Explicit allow-list: no profile, business account or other private field. */
export function serializeSharedState(state: SharedState): string {
  return JSON.stringify({
    locationId: state.locationId,
    preferences: state.preferences,
  });
}
