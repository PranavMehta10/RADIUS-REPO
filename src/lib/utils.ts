import { Platform } from 'react-native';

import type { Business, MenuItem, Place, QuantityUnit, SearchFilters } from '@/types';

/**
 * A card that contains its own buttons must not render as a <button> on web,
 * where nested interactive elements are invalid HTML and break hydration.
 * Native keeps the button role so assistive tech still announces the card.
 */
export const CARD_ROLE = Platform.OS === 'web' ? undefined : 'button';

/** Portion units a venue can publish, with the label used in the menu. */
export const QUANTITY_UNITS: { key: QuantityUnit; label: string; suffix: string }[] = [
  { key: 'g', label: 'Grams', suffix: 'g' },
  { key: 'kg', label: 'Kilograms', suffix: 'kg' },
  { key: 'ml', label: 'Millilitres', suffix: 'ml' },
  { key: 'L', label: 'Litres', suffix: 'L' },
  { key: 'piece', label: 'Pieces', suffix: 'pieces' },
  { key: 'slice', label: 'Slices', suffix: 'slices' },
  { key: 'plate', label: 'Plates', suffix: 'plates' },
  { key: 'bowl', label: 'Bowls', suffix: 'bowls' },
  { key: 'serving', label: 'Servings', suffix: 'servings' },
  { key: 'custom', label: 'Custom description', suffix: '' },
];

/**
 * The portion a venue publishes for an item, e.g. "250 g" or "8 inches".
 * Returns undefined when the venue has not provided one — nothing is invented.
 */
export function formatPortion(item: Pick<MenuItem, 'quantity' | 'unit' | 'portion'>): string | undefined {
  if (item.portion?.trim()) return item.portion.trim();
  if (item.quantity == null || !item.unit) return undefined;
  const suffix = QUANTITY_UNITS.find((unit) => unit.key === item.unit)?.suffix;
  if (!suffix) return undefined;
  return `${item.quantity} ${suffix}`;
}

/** How many servings the portion yields, when the venue states it. */
export function formatServings(
  item: Pick<MenuItem, 'servings'>,
): string | undefined {
  if (!item.servings) return undefined;
  return `Serves ${item.servings}`;
}

export const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export function formatCost(value: number) {
  return inr.format(value).replace('₹', '₹');
}

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earth = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earth * Math.asin(Math.sqrt(h));
}

export function distanceKm(business: Business, place: Place) {
  return haversineKm(place, business) * 1.18;
}

export function formatDistance(km: number) {
  if (km < 0.1) return 'Nearby';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

export function sameCity(business: Business, place: Place) {
  return business.city.toLowerCase() === place.city.toLowerCase();
}

export function getNextDays(count: number) {
  const days: { iso: string; weekday: string; day: string; month: string; full: string }[] = [];
  const today = new Date();
  for (let i = 0; i < count; i += 1) {
    const date = new Date(today);
    date.setDate(today.getDate() + i);
    days.push({
      iso: date.toISOString().slice(0, 10),
      weekday: date.toLocaleDateString('en-IN', { weekday: 'short' }),
      day: date.toLocaleDateString('en-IN', { day: '2-digit' }),
      month: date.toLocaleDateString('en-IN', { month: 'short' }),
      full: date.toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    });
  }
  return days;
}

export function dateFromOffset(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatBookingDate(iso: string) {
  const date = new Date(`${iso}T12:00:00`);
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function formatLongDate(iso: string) {
  const date = new Date(`${iso}T12:00:00`);
  return date.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

export function bookingCode() {
  return `RDS-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

export function pluralize(count: number, word: string, plural?: string) {
  return `${count} ${count === 1 ? word : plural ?? `${word}s`}`;
}

export function matchesBudget(cost: number, budget: string | null) {
  if (!budget) return true;
  if (budget === 'Under ₹1,000') return cost < 1000;
  if (budget === '₹1,000 – ₹2,000') return cost >= 1000 && cost <= 2000;
  if (budget === '₹2,000 – ₹3,500') return cost > 2000 && cost <= 3500;
  if (budget === '₹3,500+') return cost > 3500;
  return true;
}

export function filterBusinesses(
  businesses: Business[],
  location: Place,
  filters: SearchFilters,
  query: string,
) {
  const term = query.trim().toLowerCase();
  const activeCuisines = filters.cuisines.map((cuisine) => cuisine.toLowerCase());

  const result = businesses.filter((business) => {
    if (filters.category !== 'all' && business.categoryId !== filters.category) return false;
    if (!matchesBudget(business.costForTwo, filters.budget)) return false;
    if (filters.openNow && !business.openNow) return false;
    if (filters.vegetarian && !business.facilities.includes('Vegetarian')) return false;
    if (filters.parking && !business.facilities.includes('Parking')) return false;
    if (filters.wifi && !business.facilities.includes('Wi-Fi')) return false;
    if (filters.outdoor && !business.facilities.includes('Outdoor seating')) return false;
    if (filters.petFriendly && !business.facilities.includes('Pet-friendly')) return false;
    if (filters.dateNight && !business.vibes.includes('Date night')) return false;
    if (filters.familyFriendly && !business.vibes.includes('Family-friendly')) return false;
    if (filters.workFriendly && !business.vibes.includes('Work-friendly')) return false;
    if (filters.reservations && !business.bookingAvailable) return false;

    if (activeCuisines.length > 0) {
      const haystack = `${business.cuisine} ${business.categoryLabel} ${business.tagline}`.toLowerCase();
      if (!activeCuisines.some((cuisine) => haystack.includes(cuisine))) return false;
    }

    if (term) {
      const haystack = [
        business.name,
        business.cuisine,
        business.categoryLabel,
        business.neighborhood,
        business.city,
        business.tagline,
        business.description,
        ...business.vibes,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(term)) return false;
    }

    return true;
  });

  return result.sort((a, b) => {
    if (filters.sort === 'rating') return b.rating - a.rating;
    if (filters.sort === 'popularity') return b.reviewCount - a.reviewCount;
    if (filters.sort === 'distance') {
      return distanceKm(a, location) - distanceKm(b, location);
    }
    const scoreA = (a.featured ? 2 : 0) + a.rating + (a.trending ? 0.5 : 0);
    const scoreB = (b.featured ? 2 : 0) + b.rating + (b.trending ? 0.5 : 0);
    return scoreB - scoreA;
  });
}

export function activeFilterCount(filters: SearchFilters) {
  let count = 0;
  if (filters.category !== 'all') count += 1;
  if (filters.budget) count += 1;
  count += filters.cuisines.length;
  if (filters.openNow) count += 1;
  if (filters.vegetarian) count += 1;
  if (filters.parking) count += 1;
  if (filters.wifi) count += 1;
  if (filters.outdoor) count += 1;
  if (filters.petFriendly) count += 1;
  if (filters.dateNight) count += 1;
  if (filters.familyFriendly) count += 1;
  if (filters.workFriendly) count += 1;
  if (filters.reservations) count += 1;
  return count;
}

export function defaultFilters(): SearchFilters {
  return {
    category: 'all',
    budget: null,
    cuisines: [],
    sort: 'recommended',
    openNow: false,
    vegetarian: false,
    parking: false,
    wifi: false,
    outdoor: false,
    petFriendly: false,
    dateNight: false,
    familyFriendly: false,
    workFriendly: false,
    reservations: false,
  };
}

export function timeAgoDate(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
}
