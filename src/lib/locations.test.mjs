import assert from 'node:assert/strict';
import test from 'node:test';

import { businessIdsInPlace, filterByPlace, isBusinessInPlace } from './locations.ts';

const PANCHKULA_SECTOR_8 = { id: 'panchkula-8', kind: 'locality', city: 'Panchkula' };
const CHANDIGARH_SECTOR_8 = { id: 'chd-8', kind: 'locality', city: 'Chandigarh' };
const CHANDIGARH_CITY = { id: 'city-chd', kind: 'city', city: 'Chandigarh' };
const PANCHKULA_SECTOR_16 = { id: 'panchkula-16', kind: 'locality', city: 'Panchkula' };
const ALL_AREAS = { id: 'all', kind: 'all', city: 'All areas' };
const SUKHNA_LAKE = { id: 'sukhna', kind: 'landmark', city: 'Chandigarh' };

const BUSINESSES = [
  { id: 'baithak-house', city: 'Panchkula', placeId: 'panchkula-8' },
  { id: 'cine-club', city: 'Chandigarh', placeId: 'chd-8' },
  { id: 'terrace-house', city: 'Panchkula', placeId: 'panchkula-16' },
  // A future business saved without a canonical place: it belongs to its city
  // but must never be guessed into a sector.
  { id: 'legacy-unmapped', city: 'Chandigarh' },
];

const POSTS = [
  { id: 'reel-baithak', businessId: 'baithak-house' },
  { id: 'reel-cine', businessId: 'cine-club' },
  { id: 'reel-terrace', businessId: 'terrace-house' },
  { id: 'reel-legacy', businessId: 'legacy-unmapped' },
];

const REVIEWS = [
  { id: 'review-baithak', businessId: 'baithak-house' },
  { id: 'review-cine', businessId: 'cine-club' },
];

test('a sector matches only businesses whose canonical place is that id', () => {
  assert.deepEqual(
    filterByPlace(POSTS, PANCHKULA_SECTOR_8, BUSINESSES).map((post) => post.id),
    ['reel-baithak'],
  );
});

test('the same sector label in two cities never cross-matches', () => {
  assert.deepEqual(
    filterByPlace(POSTS, CHANDIGARH_SECTOR_8, BUSINESSES).map((post) => post.id),
    ['reel-cine'],
  );
  assert.equal(isBusinessInPlace(BUSINESSES[0], CHANDIGARH_SECTOR_8), false);
});

test('a city place includes every business in that city, mapped or not', () => {
  assert.deepEqual(
    filterByPlace(POSTS, CHANDIGARH_CITY, BUSINESSES).map((post) => post.id),
    ['reel-cine', 'reel-legacy'],
  );
});

test('Sector 16 is matched by its canonical id', () => {
  assert.deepEqual(
    filterByPlace(POSTS, PANCHKULA_SECTOR_16, BUSINESSES).map((post) => post.id),
    ['reel-terrace'],
  );
});

test('All areas returns the complete, unfiltered Feed', () => {
  assert.deepEqual(
    filterByPlace(POSTS, ALL_AREAS, BUSINESSES).map((post) => post.id),
    ['reel-baithak', 'reel-cine', 'reel-terrace', 'reel-legacy'],
  );
  assert.deepEqual(businessIdsInPlace(BUSINESSES, ALL_AREAS), new Set(BUSINESSES.map((b) => b.id)));
  assert.equal(isBusinessInPlace(BUSINESSES[3], ALL_AREAS), true);
});

test('All areas is a separate state from the current Sector 16 area', () => {
  const sector16 = filterByPlace(POSTS, PANCHKULA_SECTOR_16, BUSINESSES).map((post) => post.id);
  assert.deepEqual(sector16, ['reel-terrace']);
  assert.notDeepEqual(
    filterByPlace(POSTS, ALL_AREAS, BUSINESSES).map((post) => post.id),
    sector16,
  );
});

test('a landmark with no published content returns nothing, never nearby content', () => {
  assert.deepEqual(businessIdsInPlace(BUSINESSES, SUKHNA_LAKE), new Set());
  assert.deepEqual(filterByPlace(POSTS, SUKHNA_LAKE, BUSINESSES), []);
});

test('reviews inherit their restaurant location', () => {
  assert.deepEqual(
    filterByPlace(REVIEWS, PANCHKULA_SECTOR_8, BUSINESSES).map((review) => review.id),
    ['review-baithak'],
  );
  assert.deepEqual(
    filterByPlace(REVIEWS, CHANDIGARH_SECTOR_8, BUSINESSES).map((review) => review.id),
    ['review-cine'],
  );
  assert.deepEqual(filterByPlace(REVIEWS, PANCHKULA_SECTOR_16, BUSINESSES), []);
});

test('filtering preserves the incoming order', () => {
  const mixed = [
    { id: 'third', businessId: 'legacy-unmapped' },
    { id: 'first', businessId: 'cine-club' },
    { id: 'second', businessId: 'legacy-unmapped' },
  ];
  assert.deepEqual(
    filterByPlace(mixed, CHANDIGARH_CITY, BUSINESSES).map((item) => item.id),
    ['third', 'first', 'second'],
  );
});
