import type { Business, Place } from '@/types';

/**
 * Canonical location matching for local RADIUS content.
 *
 * A business stores one canonical `placeId` from `PLACES`. Posts and reviews
 * are attached to a business, so they inherit that place rather than carrying
 * a location of their own. Matching is always by id for sectors and
 * localities: a label such as "Sector 8" exists in both Panchkula and
 * Chandigarh, so comparing names would mix two different areas. City places
 * are the only exception, and they match on the selected city's own name.
 *
 * `ALL_AREAS` is a selection, not a place: it means "no location filter" and
 * returns the original, complete Feed. It is deliberately separate from the
 * approximate current area (Sector 16, Panchkula), which is a real sector.
 *
 * This module works on plain values — it does not read Supabase, and it never
 * changes what data exists. Once the backend feed exists, the same rule moves
 * into the query layer.
 */

type PlaceRef = Pick<Place, 'id' | 'kind' | 'city'>;
type LocatedBusiness = Pick<Business, 'id' | 'city' | 'placeId'>;
type LocatedContent = { businessId: string };

export function isAllAreas(place: PlaceRef): boolean {
  return place.kind === 'all';
}

export function isBusinessInPlace(business: LocatedBusiness, place: PlaceRef): boolean {
  if (isAllAreas(place)) return true;
  if (place.kind === 'city') {
    return business.city.toLowerCase() === place.city.toLowerCase();
  }
  // Businesses without a canonical place are intentionally excluded from a
  // sector rather than guessed into one from a matching label.
  return business.placeId === place.id;
}

export function businessIdsInPlace(
  businesses: LocatedBusiness[],
  place: PlaceRef,
): Set<string> {
  if (isAllAreas(place)) {
    return new Set(businesses.map((business) => business.id));
  }
  return new Set(
    businesses
      .filter((business) => isBusinessInPlace(business, place))
      .map((business) => business.id),
  );
}

/**
 * Filters reels, customer-review posts or long-form reviews by place. Every
 * item is linked to a business, and the business owns the canonical place, so
 * one rule keeps all three consistent.
 */
export function filterByPlace<T extends LocatedContent>(
  items: T[],
  place: PlaceRef,
  businesses: LocatedBusiness[],
): T[] {
  const businessIds = businessIdsInPlace(businesses, place);
  return items.filter((item) => businessIds.has(item.businessId));
}
