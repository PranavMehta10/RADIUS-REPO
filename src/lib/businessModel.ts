import type { Business, CategoryId, ImageRef, MenuSection, Offer } from '@/types';

/**
 * Pure business/onboarding model: types, validation helpers and the mapping
 * from Supabase rows to the app's view models. Deliberately free of any
 * Supabase, React Native or network import so it can be unit-tested in Node.
 */


export interface BusinessHoursInput {
  open?: string;
  close?: string;
}

export interface RegistrationInput {
  name: string;
  tagline?: string;
  description?: string;
  businessType: 'restaurant' | 'cafe' | 'bar' | 'venue' | 'experience';
  locationId: string;
  categoryId?: string | null;
  cuisine?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  avgCostForTwo?: number | null;
  priceLevel?: number | null;
  hours?: BusinessHoursInput;
}

export interface ManagedBusiness {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  cuisine: string | null;
  businessType: string;
  status: string;
  approvalStatus: string;
  reviewNote: string | null;
  phone: string | null;
  instagram: string | null;
  website: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string;
  sector: string | null;
  locality: string | null;
  locationId: string | null;
  avgCostForTwo: number | null;
  priceLevel: number | null;
  coverPath: string | null;
  logoPath: string | null;
  hours: BusinessHoursInput | null;
  bookingAvailable: boolean;
  rating: number;
  reviewCount: number;
  createdAt: string;
  role: 'owner' | 'manager' | 'staff';
  coverUrl: string | null;
  logoUrl: string | null;
  categoryName: string | null;
  categorySlug: string | null;
}

export interface LocationOption {
  id: string;
  name: string;
  kind: string;
  cityId: string | null;
  cityName: string | null;
}

export interface CategoryOption {
  id: string;
  name: string;
  slug: string;
}

export interface ReelSummary {
  id: string;
  caption: string;
  likes: number;
  createdAt: string;
}

export interface MenuItemInput {
  name: string;
  description?: string | null;
  price: number;
  isAvailable: boolean;
  isSignature?: boolean;
  portionQuantity?: number | null;
  portionUnit?: string | null;
  portionLabel?: string | null;
  servings?: number | null;
  imagePath?: string | null;
}

export interface BusinessProfilePatch {
  name?: string;
  tagline?: string | null;
  description?: string | null;
  cuisine?: string | null;
  phone?: string | null;
  instagram?: string | null;
  website?: string | null;
  address_line1?: string | null;
  address_line2?: string | null;
  location_id?: string;
  avg_cost_for_two?: number | null;
  price_level?: number | null;
  hours?: BusinessHoursInput;
  cover_path?: string | null;
  logo_path?: string | null;
  booking_available?: boolean;
}

export interface RawBusiness {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  cuisine: string | null;
  business_type: string;
  status: string;
  approval_status: string;
  review_note: string | null;
  phone: string | null;
  instagram: string | null;
  website: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string;
  sector: string | null;
  locality: string | null;
  location_id: string | null;
  avg_cost_for_two: string | number | null;
  price_level: number | null;
  cover_path: string | null;
  logo_path: string | null;
  hours: Record<string, unknown> | null;
  booking_available: boolean;
  rating_avg: string | number;
  review_count: number;
  created_at: string;
  location?: {
    id: string;
    name: string;
    kind: string;
    latitude: number | null;
    longitude: number | null;
  } | null;
  business_categories?:
    | { is_primary: boolean; categories: { id: string; name: string; slug: string } | null }[]
    | null;
  business_media?: { media_type: string; storage_path: string; position: number }[] | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isBusinessId(value: string | undefined | null): boolean {
  return typeof value === 'string' && UUID_RE.test(value);
}

// Venues without a published cover still deserve a designed poster, not a
// flat placeholder. This is the shared RADIUS cover art used everywhere a
// business or event has no photograph of its own. Node's unit-test runner has
// no asset pipeline, so it gets a data URI instead of the packaged image.
const NODE_COVER_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export const EMPTY_COVER: ImageRef =
  typeof require === 'function'
    ? require('../../assets/images/radius-cover-halo.jpg')
    : { uri: NODE_COVER_URI };

export function categoryLabelFor(businessType: string): string {
  switch (businessType) {
    case 'cafe':
      return 'Café';
    case 'bar':
      return 'Bar';
    case 'venue':
      return 'Venue';
    case 'experience':
      return 'Experience';
    default:
      return 'Restaurant';
  }
}

export function categoryIdFor(businessType: string, slug?: string | null): CategoryId {
  const value = slug ?? businessType;
  switch (value) {
    case 'cafes':
    case 'cafe':
      return 'cafes';
    case 'bakeries':
    case 'bakery':
      return 'bakeries';
    case 'bars':
    case 'bar':
      return 'bars';
    case 'concerts':
    case 'comedy':
    case 'movies':
    case 'sports':
    case 'activities':
    case 'workshops':
    case 'entertainment':
    case 'venue':
    case 'experience':
      return 'entertainment';
    default:
      return 'restaurants';
  }
}

/** "Shop 14, Sector 8, Chandigarh" — skips empty parts, never double commas. */
export function composeAddress(parts: {
  addressLine1?: string | null;
  addressLine2?: string | null;
  sector?: string | null;
  locality?: string | null;
  city: string;
}): string {
  const street = [parts.addressLine1, parts.addressLine2].filter(Boolean).join(', ');
  const area = parts.sector ?? parts.locality ?? null;
  return [street, area, parts.city].filter(Boolean).join(', ');
}

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/** "₹1,400" — the one currency format used across the app. */
export function formatPrice(value: number): string {
  return inr.format(value);
}

/** Shown instead of a price a venue never published. Never "₹0". */
export const PRICE_NOT_LISTED = 'Price not listed';

/** "₹1,400 for two", or the honest missing-price label. */
export function costForTwoLabel(business: {
  costForTwo: number;
  costForTwoKnown?: boolean;
}): string {
  if (business.costForTwoKnown === false) return PRICE_NOT_LISTED;
  return `${formatPrice(business.costForTwo)} for two`;
}

/** "₹1,400", or the honest missing-price label. */
export function costValueLabel(business: {
  costForTwo: number;
  costForTwoKnown?: boolean;
}): string {
  if (business.costForTwoKnown === false) return PRICE_NOT_LISTED;
  return formatPrice(business.costForTwo);
}

/**
 * Published venues per category for one city. The category screens list their
 * city's venues by default, so the overview counts must use the same city
 * scope or a tile would advertise places the category page never shows.
 */
export function countBusinessesByCategory(
  businesses: Business[],
  city: string,
): Partial<Record<CategoryId, number>> {
  const counts: Partial<Record<CategoryId, number>> = {};
  for (const business of businesses) {
    if (city && business.city !== city) continue;
    counts[business.categoryId] = (counts[business.categoryId] ?? 0) + 1;
  }
  return counts;
}

/**
 * Budget is a per-two price band. A venue with no published price cannot be
 * claimed to fall inside a band, so it is excluded rather than treated as ₹0.
 */
export function budgetMatches(
  costForTwo: number,
  budget: string | null,
  priceKnown = true,
): boolean {
  if (!budget) return true;
  if (!priceKnown) return false;
  if (budget === 'Under ₹1,000') return costForTwo < 1000;
  if (budget === '₹1,000 – ₹2,000') return costForTwo >= 1000 && costForTwo <= 2000;
  if (budget === '₹2,000 – ₹3,500') return costForTwo > 2000 && costForTwo <= 3500;
  if (budget === '₹3,500+') return costForTwo > 3500;
  return true;
}

export function clampPriceLevel(value: number | null | undefined): 1 | 2 | 3 | 4 {
  const level = Math.round(Number(value ?? 2));
  if (!Number.isFinite(level)) return 2;
  return Math.min(4, Math.max(1, level)) as 1 | 2 | 3 | 4;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function primaryCategory(row: RawBusiness) {
  const links = row.business_categories ?? [];
  const primary = links.find((link) => link.is_primary) ?? links[0];
  return primary?.categories ?? null;
}

export function toManagedBusiness(row: RawBusiness, urls: Record<string, string>): ManagedBusiness {
  const category = primaryCategory(row);
  const hours = row.hours ?? {};
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    tagline: row.tagline,
    description: row.description,
    cuisine: row.cuisine,
    businessType: row.business_type,
    status: row.status,
    approvalStatus: row.approval_status,
    reviewNote: row.review_note,
    phone: row.phone,
    instagram: row.instagram,
    website: row.website,
    addressLine1: row.address_line1,
    addressLine2: row.address_line2,
    city: row.city,
    sector: row.sector,
    locality: row.locality,
    locationId: row.location_id,
    avgCostForTwo: numberOrNull(row.avg_cost_for_two),
    priceLevel: row.price_level,
    coverPath: row.cover_path,
    logoPath: row.logo_path,
    hours: {
      open: text(hours.open) ?? undefined,
      close: text(hours.close) ?? undefined,
    },
    bookingAvailable: row.booking_available,
    rating: Number(row.rating_avg ?? 0),
    reviewCount: row.review_count,
    createdAt: row.created_at,
    role: 'owner',
    coverUrl: row.cover_path ? (urls[row.cover_path] ?? null) : null,
    logoUrl: row.logo_path ? (urls[row.logo_path] ?? null) : null,
    categoryName: category?.name ?? null,
    categorySlug: category?.slug ?? null,
  };
}

/**
 * Maps a public Supabase row onto the app's `Business` view model so the
 * existing RADIUS detail screen keeps its design. Bundled demo data is never
 * used for a real id.
 */
export function toPublicBusiness(
  row: RawBusiness,
  urls: Record<string, string>,
  menu: MenuSection[] = [],
): Business {
  const category = primaryCategory(row);
  const cover = row.cover_path ? urls[row.cover_path] : null;
  const gallery = (row.business_media ?? [])
    .filter((media) => media.media_type === 'image' && urls[media.storage_path])
    .sort((a, b) => a.position - b.position)
    .map((media) => ({ uri: urls[media.storage_path] }));

  return {
    id: row.id,
    name: row.name,
    categoryId: categoryIdFor(row.business_type, category?.slug),
    categoryLabel: category?.name ?? categoryLabelFor(row.business_type),
    cuisine: row.cuisine ?? category?.name ?? '',
    tagline: row.tagline ?? '',
    description: row.description ?? '',
    neighborhood: row.sector ?? row.locality ?? row.city,
    city: row.city,
    address: composeAddress({
      addressLine1: row.address_line1,
      addressLine2: row.address_line2,
      sector: row.sector,
      locality: row.locality,
      city: row.city,
    }),
    lat: row.location?.latitude ?? 0,
    lng: row.location?.longitude ?? 0,
    rating: Number(row.rating_avg ?? 0),
    reviewCount: row.review_count,
    costForTwo: numberOrNull(row.avg_cost_for_two) ?? 0,
    costForTwoKnown: (numberOrNull(row.avg_cost_for_two) ?? 0) > 0,
    priceLevel: clampPriceLevel(row.price_level),
    cover: cover ? { uri: cover } : EMPTY_COVER,
    gallery,
    offers: [] as Offer[],
    facilities: [],
    vibes: [],
    openNow: true,
    hours: {
      label: 'Today',
      open: text((row.hours ?? {}).open) ?? '—',
      close: text((row.hours ?? {}).close) ?? '—',
    },
    bookingAvailable: row.booking_available,
    menu,
    phone: row.phone ?? '',
    instagram: row.instagram ?? undefined,
  };
}

export function guessImageExtension(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('mp4')) return 'mp4';
  return 'jpg';
}

export function reelCountLabel(count: number): string {
  return count === 1 ? '1 reel' : `${count} reels`;
}

export function hasCoordinates(business: { lat: number; lng: number }): boolean {
  return business.lat !== 0 || business.lng !== 0;
}

/** Sorts sections/items the way a menu is read, keeping empty sections out. */
export function menuSectionsForDisplay(
  sections: { id: string; title: string; position: number; is_active: boolean }[],
): typeof sections {
  return [...sections].filter((section) => section.is_active).sort((a, b) => a.position - b.position);
}
