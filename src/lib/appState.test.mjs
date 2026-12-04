import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SHARED_STORAGE_KEY,
  privateStorageKey,
  readPrivateState,
  readSharedState,
  serializePrivateState,
  serializeSharedState,
} from './appState.ts';

const PREFERENCES = {
  notifications: true,
  bookingReminders: true,
  haptics: true,
  nearbySuggestions: true,
};

function demoDefaults() {
  return {
    bookings: [],
    savedBusinessIds: [],
    recentlyViewedIds: [],
    likedPostIds: [],
    savedPostIds: [],
    likedReviewIds: [],
    commentedPostIds: [],
    reviews: [{ id: 'seed-review', businessId: 'cafe-lumen', authorName: 'Seed Author' }],
    businessAccount: {
      businessId: 'miso-and-ember',
      name: 'Miso & Ember',
      tagline: 'Demo tagline',
      offers: [{ id: 'demo-offer' }],
    },
    loyalty: { tier: 'Radius Silver', points: 0, nextTierPoints: 2000 },
  };
}

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';

function writeAccount(store, userId, mutate) {
  const state = readPrivateState(store.get(privateStorageKey(userId)) ?? null, demoDefaults());
  mutate(state);
  store.set(privateStorageKey(userId), serializePrivateState(state));
}

test('shared and private keys live in different namespaces', () => {
  assert.equal(SHARED_STORAGE_KEY, '@radius/app-state/v1');
  assert.equal(privateStorageKey(ACCOUNT_A), `@radius/app-state/v1/private/${ACCOUNT_A}`);
  assert.notEqual(privateStorageKey(ACCOUNT_A), privateStorageKey(ACCOUNT_B));
  assert.ok(!privateStorageKey(ACCOUNT_A).startsWith(`${SHARED_STORAGE_KEY}/profile`));
});

test('a fresh account receives demo defaults, never the previous account rows', () => {
  const store = new Map();
  writeAccount(store, ACCOUNT_A, (state) => {
    state.businessAccount.name = 'Account A Bistro';
    state.businessAccount.phone = '+91 90000 00001';
    state.reviews = [{ id: 'review-by-a', authorName: 'Account A' }];
    state.loyalty = { tier: 'Radius Gold', points: 1240, nextTierPoints: 2000 };
    state.bookings = [{ id: 'booking-by-a', businessId: 'account-a' }];
  });

  const b = readPrivateState(store.get(privateStorageKey(ACCOUNT_B)) ?? null, demoDefaults());
  assert.equal(b.businessAccount.name, 'Miso & Ember');
  assert.equal(b.businessAccount.phone, undefined);
  assert.deepEqual(b.reviews, demoDefaults().reviews);
  assert.deepEqual(b.loyalty, demoDefaults().loyalty);
  assert.deepEqual(b.bookings, []);
});

test('two accounts on one device keep distinct business, review and loyalty state', () => {
  const store = new Map();

  writeAccount(store, ACCOUNT_A, (state) => {
    state.businessAccount.name = 'Account A Bistro';
    state.businessAccount.offers = [{ id: 'offer-by-a' }];
    state.reviews = [{ id: 'review-by-a', authorName: 'Account A' }];
    state.loyalty = { tier: 'Radius Gold', points: 1240, nextTierPoints: 2000 };
  });

  writeAccount(store, ACCOUNT_B, (state) => {
    state.businessAccount.name = 'Account B Cafe';
    state.businessAccount.offers = [{ id: 'offer-by-b' }];
    state.reviews = [{ id: 'review-by-b', authorName: 'Account B' }];
    state.loyalty = { tier: 'Radius Silver', points: 40, nextTierPoints: 1000 };
  });

  const a = readPrivateState(store.get(privateStorageKey(ACCOUNT_A)) ?? null, demoDefaults());
  const b = readPrivateState(store.get(privateStorageKey(ACCOUNT_B)) ?? null, demoDefaults());

  assert.equal(a.businessAccount.name, 'Account A Bistro');
  assert.deepEqual(a.businessAccount.offers, [{ id: 'offer-by-a' }]);
  assert.deepEqual(a.reviews, [{ id: 'review-by-a', authorName: 'Account A' }]);
  assert.deepEqual(a.loyalty, { tier: 'Radius Gold', points: 1240, nextTierPoints: 2000 });

  assert.equal(b.businessAccount.name, 'Account B Cafe');
  assert.deepEqual(b.businessAccount.offers, [{ id: 'offer-by-b' }]);
  assert.deepEqual(b.reviews, [{ id: 'review-by-b', authorName: 'Account B' }]);
  assert.deepEqual(b.loyalty, { tier: 'Radius Silver', points: 40, nextTierPoints: 1000 });
});

test('switching A -> B -> A returns each account its own rows', () => {
  const store = new Map();

  writeAccount(store, ACCOUNT_A, (state) => {
    state.businessAccount.name = 'A first write';
    state.savedBusinessIds = ['a-saved-place'];
    state.reviews = [{ id: 'review-by-a' }];
  });

  writeAccount(store, ACCOUNT_B, (state) => {
    state.businessAccount.name = 'B first write';
    state.savedBusinessIds = ['b-saved-place'];
    state.reviews = [{ id: 'review-by-b' }];
  });

  writeAccount(store, ACCOUNT_A, (state) => {
    assert.equal(state.businessAccount.name, 'A first write');
    assert.deepEqual(state.savedBusinessIds, ['a-saved-place']);
    assert.deepEqual(state.reviews, [{ id: 'review-by-a' }]);
    state.businessAccount.tagline = 'A second write';
  });

  const a = readPrivateState(store.get(privateStorageKey(ACCOUNT_A)) ?? null, demoDefaults());
  const b = readPrivateState(store.get(privateStorageKey(ACCOUNT_B)) ?? null, demoDefaults());

  assert.equal(a.businessAccount.tagline, 'A second write');
  assert.equal(a.businessAccount.name, 'A first write');
  assert.equal(b.businessAccount.name, 'B first write');
  assert.equal(b.businessAccount.tagline, 'Demo tagline');
  assert.deepEqual(b.reviews, [{ id: 'review-by-b' }]);
});

test('corrupt or malformed private blobs fall back to defaults', () => {
  const store = new Map([[privateStorageKey(ACCOUNT_A), '{not json']]);
  const corrupted = readPrivateState(store.get(privateStorageKey(ACCOUNT_A)), demoDefaults());
  assert.deepEqual(corrupted, demoDefaults());

  const partial = readPrivateState(
    JSON.stringify({
      businessAccount: { name: 'Partial Business' },
      loyalty: { points: 12, tier: 7, nextTierPoints: Number.NaN },
      savedBusinessIds: ['keep', 4, null, 'also-keep'],
      reviews: 'not-an-array',
    }),
    demoDefaults(),
  );

  assert.equal(partial.businessAccount.name, 'Partial Business');
  assert.equal(partial.businessAccount.tagline, 'Demo tagline');
  assert.deepEqual(partial.businessAccount.offers, [{ id: 'demo-offer' }]);
  assert.deepEqual(partial.savedBusinessIds, ['keep', 'also-keep']);
  assert.deepEqual(partial.reviews, demoDefaults().reviews);
  assert.deepEqual(partial.loyalty, { tier: 'Radius Silver', points: 12, nextTierPoints: 2000 });
  assert.deepEqual(partial.bookings, []);
});

test('the shared blob stores only location and preferences', () => {
  const serialized = serializeSharedState({ locationId: 'sector-17', preferences: PREFERENCES });
  const parsed = JSON.parse(serialized);
  assert.deepEqual(Object.keys(parsed).sort(), ['locationId', 'preferences']);
  assert.equal(parsed.businessAccount, undefined);
  assert.equal(parsed.profile, undefined);
  assert.equal(parsed.reviews, undefined);
});

test('legacy shared blobs with account data are ignored', () => {
  const legacy = JSON.stringify({
    locationId: 'panchkula',
    preferences: { ...PREFERENCES, haptics: false, unknownPreference: true },
    businessAccount: { name: 'Previous Account Bistro' },
    profile: { name: 'Previous Account', email: 'previous@example.com', points: 9999 },
    reviews: [{ id: 'previous-review' }],
    bookings: [{ id: 'previous-booking' }],
  });

  const shared = readSharedState(legacy, {
    locationId: 'default-location',
    preferences: PREFERENCES,
  });

  assert.deepEqual(shared, {
    locationId: 'panchkula',
    preferences: { ...PREFERENCES, haptics: false },
  });
  assert.equal('businessAccount' in shared, false);
  assert.equal('profile' in shared, false);
});

test('invalid shared values fall back without throwing', () => {
  assert.deepEqual(
    readSharedState(null, { locationId: 'default-location', preferences: PREFERENCES }),
    { locationId: 'default-location', preferences: PREFERENCES },
  );
  assert.deepEqual(
    readSharedState('[]', { locationId: 'default-location', preferences: PREFERENCES }),
    { locationId: 'default-location', preferences: PREFERENCES },
  );
  assert.deepEqual(
    readSharedState('not-json', { locationId: 'default-location', preferences: PREFERENCES }),
    { locationId: 'default-location', preferences: PREFERENCES },
  );
  assert.deepEqual(
    readSharedState(
      JSON.stringify({ locationId: 42, preferences: 'nope' }),
      { locationId: 'default-location', preferences: PREFERENCES },
    ),
    { locationId: 'default-location', preferences: PREFERENCES },
  );
});
