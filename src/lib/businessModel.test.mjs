import assert from 'node:assert/strict';
import test from 'node:test';

import {
  budgetMatches,
  categoryIdFor,
  categoryLabelFor,
  clampPriceLevel,
  costForTwoLabel,
  costValueLabel,
  countBusinessesByCategory,
  composeAddress,
  guessImageExtension,
  isBusinessId,
  menuSectionsForDisplay,
  reelCountLabel,
  toManagedBusiness,
  toPublicBusiness,
} from './businessModel.ts';

const BUSINESS_ID = '0a1ee568-c361-4048-84b6-c67da0793dab';

const row = {
  id: BUSINESS_ID,
  name: 'Saffron Loft',
  slug: 'saffron-loft',
  tagline: 'Kashmiri feasts',
  description: 'A quiet room above the market.',
  cuisine: 'Kashmiri',
  business_type: 'restaurant',
  status: 'published',
  approval_status: 'approved',
  review_note: null,
  phone: '+91 90000 00001',
  instagram: '@saffron',
  website: null,
  address_line1: 'Shop 14',
  address_line2: null,
  city: 'Chandigarh',
  sector: 'Sector 9',
  locality: null,
  location_id: 'loc-9',
  avg_cost_for_two: '1400.00',
  price_level: 3,
  cover_path: 'biz/cover.jpg',
  logo_path: null,
  hours: { open: '11:00 AM', close: '11:00 PM' },
  booking_available: true,
  rating_avg: '4.50',
  review_count: 12,
  created_at: '2026-11-19T00:00:00Z',
  location: { id: 'loc-9', name: 'Sector 9', kind: 'sector', latitude: 30.74, longitude: 76.78 },
  business_categories: [
    { is_primary: true, categories: { id: 'c1', name: 'Restaurants', slug: 'restaurants' } },
  ],
  business_media: [
    { media_type: 'image', storage_path: 'biz/gallery-2.jpg', position: 2 },
    { media_type: 'image', storage_path: 'biz/gallery-1.jpg', position: 1 },
    { media_type: 'video', storage_path: 'biz/clip.mp4', position: 0 },
  ],
};

test('real ids are UUIDs, demo ids are not', () => {
  assert.equal(isBusinessId(BUSINESS_ID), true);
  assert.equal(isBusinessId(BUSINESS_ID.toUpperCase()), true);
  assert.equal(isBusinessId('miso-and-ember'), false);
  assert.equal(isBusinessId(undefined), false);
  assert.equal(isBusinessId(''), false);
});

test('business type maps to the app category id and label', () => {
  assert.equal(categoryIdFor('restaurant', 'restaurants'), 'restaurants');
  assert.equal(categoryIdFor('cafe', null), 'cafes');
  assert.equal(categoryIdFor('bar', 'bars'), 'bars');
  assert.equal(categoryIdFor('experience', null), 'entertainment');
  assert.equal(categoryIdFor('restaurant', 'bakeries'), 'bakeries');
  assert.equal(categoryIdFor('restaurant', 'unknown-slug'), 'restaurants');
  assert.equal(categoryLabelFor('cafe'), 'Café');
  assert.equal(categoryLabelFor('restaurant'), 'Restaurant');
});

test('address never produces double separators or a dangling area', () => {
  assert.equal(
    composeAddress({ addressLine1: 'Shop 14', sector: 'Sector 9', city: 'Chandigarh' }),
    'Shop 14, Sector 9, Chandigarh',
  );
  assert.equal(
    composeAddress({ addressLine1: null, locality: 'Sector 9', city: 'Chandigarh' }),
    'Sector 9, Chandigarh',
  );
  assert.equal(composeAddress({ city: 'Chandigarh' }), 'Chandigarh');
  assert.equal(
    composeAddress({ addressLine1: 'A', addressLine2: 'B', city: 'C' }),
    'A, B, C',
  );
});

test('price level is clamped to the schema range', () => {
  assert.equal(clampPriceLevel(3), 3);
  assert.equal(clampPriceLevel(9), 4);
  assert.equal(clampPriceLevel(0), 1);
  assert.equal(clampPriceLevel(null), 2);
  assert.equal(clampPriceLevel(Number.NaN), 2);
});

test('public mapping uses real signed media and real menu data', () => {
  const urls = {
    'biz/cover.jpg': 'https://staging.example/signed-cover',
    'biz/gallery-1.jpg': 'https://staging.example/gallery-1',
    'biz/gallery-2.jpg': 'https://staging.example/gallery-2',
  };
  const business = toPublicBusiness(
    row,
    urls,
    [
      {
        id: 's1',
        name: 'Small plates',
        items: [{ id: 'i1', name: 'Paneer tikka', price: 360 }],
      },
    ],
  );

  assert.equal(business.id, BUSINESS_ID);
  assert.equal(business.name, 'Saffron Loft');
  assert.equal(business.categoryLabel, 'Restaurants');
  assert.equal(business.categoryId, 'restaurants');
  assert.equal(business.neighborhood, 'Sector 9');
  assert.equal(business.address, 'Shop 14, Sector 9, Chandigarh');
  assert.equal(business.costForTwo, 1400);
  assert.equal(business.priceLevel, 3);
  assert.equal(business.rating, 4.5);
  assert.equal(business.reviewCount, 12);
  assert.equal(business.bookingAvailable, true);
  assert.deepEqual(business.cover, { uri: 'https://staging.example/signed-cover' });
  // Video media is never used as a still gallery image.
  assert.deepEqual(business.gallery, [
    { uri: 'https://staging.example/gallery-1' },
    { uri: 'https://staging.example/gallery-2' },
  ]);
  assert.equal(business.menu.length, 1);
  assert.equal(business.menu[0].items[0].price, 360);
  assert.equal(business.lat, 30.74);
  assert.equal(business.hours.close, '11:00 PM');
  // Offers are not part of this milestone and must not leak demo content.
  assert.deepEqual(business.offers, []);
});

test('a venue without a cover gets a neutral placeholder, never a demo photo', () => {
  const business = toPublicBusiness({ ...row, cover_path: null, business_media: [] }, {});
  assert.notEqual(business.cover, undefined);
  assert.ok(typeof business.cover === 'object');
  assert.match(String(business.cover.uri), /^data:image\/png;base64,/);
  assert.deepEqual(business.gallery, []);
});

test('missing hours render as an explicit dash instead of "undefined"', () => {
  const business = toPublicBusiness({ ...row, hours: {} }, {});
  assert.equal(business.hours.open, '—');
  assert.equal(business.hours.close, '—');
});

test('managed mapping exposes approval state and signed media', () => {
  const managed = toManagedBusiness(
    { ...row, approval_status: 'rejected', review_note: 'Add a cover photo' },
    { 'biz/cover.jpg': 'https://staging.example/cover' },
  );
  assert.equal(managed.approvalStatus, 'rejected');
  assert.equal(managed.reviewNote, 'Add a cover photo');
  assert.equal(managed.coverUrl, 'https://staging.example/cover');
  assert.equal(managed.categoryName, 'Restaurants');
  assert.equal(managed.avgCostForTwo, 1400);
});

test('managed mapping falls back to the first category when none is primary', () => {
  const managed = toManagedBusiness(
    {
      ...row,
      business_categories: [
        { is_primary: false, categories: { id: 'c2', name: 'Cafés', slug: 'cafes' } },
      ],
    },
    {},
  );
  assert.equal(managed.categoryName, 'Cafés');
  assert.equal(managed.categorySlug, 'cafes');
});

test('image extension follows the uploaded mime type', () => {
  assert.equal(guessImageExtension('image/png'), 'png');
  assert.equal(guessImageExtension('image/webp'), 'webp');
  assert.equal(guessImageExtension('image/jpeg'), 'jpg');
  assert.equal(guessImageExtension('video/mp4'), 'mp4');
});

test('menu display keeps active sections in position order', () => {
  const ordered = menuSectionsForDisplay([
    { id: 'b', title: 'Desserts', position: 2, is_active: true },
    { id: 'x', title: 'Hidden', position: 1, is_active: false },
    { id: 'a', title: 'Small plates', position: 1, is_active: true },
  ]);
  assert.deepEqual(
    ordered.map((section) => section.id),
    ['a', 'b'],
  );
});

test('reel count labels are grammatical', () => {
  assert.equal(reelCountLabel(0), '0 reels');
  assert.equal(reelCountLabel(1), '1 reel');
  assert.equal(reelCountLabel(4), '4 reels');
});

test('a venue without an average cost is marked unknown, never priced at zero', () => {
  const business = toPublicBusiness({ ...row, avg_cost_for_two: null }, {});
  assert.equal(business.costForTwo, 0);
  assert.equal(business.costForTwoKnown, false);
  assert.equal(costForTwoLabel(business), 'Price not listed');
  assert.equal(costValueLabel(business), 'Price not listed');
});

test('a published price is formatted and flagged as known', () => {
  const business = toPublicBusiness(row, {});
  assert.equal(business.costForTwoKnown, true);
  assert.match(costForTwoLabel(business), /^₹1,400 for two$/);
  assert.equal(costValueLabel(business), '₹1,400');
  // Bundled demo venues carry no flag and stay priced.
  assert.equal(costForTwoLabel({ costForTwo: 900 }), '₹900 for two');
});

test('category counts are city-scoped and follow the category screens', () => {
  const counts = countBusinessesByCategory(
    [
      { categoryId: 'restaurants', city: 'Chandigarh' },
      { categoryId: 'restaurants', city: 'Chandigarh' },
      { categoryId: 'restaurants', city: 'Mohali' },
      { categoryId: 'cafes', city: 'Chandigarh' },
    ],
    'Chandigarh',
  );
  assert.equal(counts.restaurants, 2);
  assert.equal(counts.cafes, 1);
  // A category with no venues is simply absent; callers render it as zero.
  assert.equal(counts.bars, undefined);
  assert.deepEqual(countBusinessesByCategory([], 'Chandigarh'), {});
});

test('budget bands exclude venues with no published price', () => {
  assert.equal(budgetMatches(0, 'Under ₹1,000', false), false);
  assert.equal(budgetMatches(0, 'Under ₹1,000', true), true);
  assert.equal(budgetMatches(0, null, false), true);
  assert.equal(budgetMatches(1400, '₹1,000 – ₹2,000'), true);
  assert.equal(budgetMatches(3200, '₹2,000 – ₹3,500'), true);
  assert.equal(budgetMatches(3600, '₹3,500+'), true);
  assert.equal(budgetMatches(900, '₹3,500+'), false);
});
