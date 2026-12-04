import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BusinessCard } from '@/components/business/BusinessCard';
import { AppText, SerifText } from '@/components/ui/AppText';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button, IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { SearchBar } from '@/components/ui/SearchBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import {
  BUDGETS,
  CATEGORIES,
  CUISINES,
  FILTER_TOGGLES,
  PLACES,
} from '@/data/places';
import { useApp } from '@/lib/AppContext';
import { usePublishedBusinesses } from '@/lib/usePublicBusiness';
import {
  activeFilterCount,
  defaultFilters,
  filterBusinesses,
  pluralize,
} from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';
import type { CategoryId, Place, SearchFilters } from '@/types';

const SORTS = [
  { key: 'recommended', label: 'Recommended' },
  { key: 'distance', label: 'Nearest' },
  { key: 'rating', label: 'Top rated' },
  { key: 'popularity', label: 'Popular' },
] as const;

type ToggleKey = (typeof FILTER_TOGGLES)[number]['key'];
type SortKey = SearchFilters['sort'];

const VIBES: { key: ToggleKey; label: string }[] = [
  { key: 'dateNight', label: 'Date night' },
  { key: 'familyFriendly', label: 'Family-friendly' },
  { key: 'workFriendly', label: 'Work-friendly' },
  { key: 'outdoor', label: 'Outdoor seating' },
  { key: 'petFriendly', label: 'Pet-friendly' },
];

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string; sort?: string; filters?: string; q?: string }>();
  const { location, setLocation, haptic } = useApp();
  const { showToast } = useToast();
  const { businesses, loading: loadingBusinesses, error: businessError, reload } =
    usePublishedBusinesses();

  const categoryParam = CATEGORIES.find((category) => category.id === params.category)?.id;
  const sortParam = SORTS.find((sort) => sort.key === params.sort)?.key;

  const [query, setQuery] = useState(params.q ?? '');
  const [filters, setFilters] = useState<SearchFilters>({
    ...defaultFilters(),
    category: categoryParam ?? 'all',
    sort: sortParam ?? 'recommended',
  });
  const [draft, setDraft] = useState<SearchFilters>(filters);
  const [filterOpen, setFilterOpen] = useState(params.filters === '1');
  const [searching, setSearching] = useState(false);
  const [allCities, setAllCities] = useState(false);

  const filterCount = activeFilterCount(filters);
  const loading = searching || (loadingBusinesses && businesses.length === 0);

  // Filtering runs against the live published catalogue already in memory, so
  // typing never triggers another request.
  const results = useMemo(() => {
    const filtered = filterBusinesses(businesses, location, filters, query);
    return allCities ? filtered : filtered.filter((business) => business.city === location.city);
  }, [allCities, businesses, filters, location, query]);

  const placeMatches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (term.length < 2) return [];
    return PLACES.filter(
      (place) =>
        place.id !== location.id &&
        `${place.label} ${place.area} ${place.city} ${place.subtitle ?? ''}`
          .toLowerCase()
          .includes(term),
    ).slice(0, 2);
  }, [location.id, query]);

  const runSearch = (nextFilters: SearchFilters = filters) => {
    setSearching(true);
    setTimeout(() => {
      setFilters(nextFilters);
      setSearching(false);
    }, 280);
  };

  const openFilters = () => {
    setDraft(filters);
    setFilterOpen(true);
  };

  const applyFilters = () => {
    setFilterOpen(false);
    runSearch(draft);
    haptic('light');
  };

  const resetFilters = () => {
    setDraft({
      ...defaultFilters(),
      category: 'all',
      sort: 'recommended',
    });
  };

  const choosePlace = (place: Place) => {
    setLocation(place);
    setQuery('');
    setAllCities(false);
    haptic('medium');
    showToast(`Results updated for ${place.label}`, 'success');
  };

  const changeSort = (sort: SortKey) => {
    const next: SearchFilters = { ...filters, sort };
    setDraft(next);
    runSearch(next);
  };

  const toggleDraft = (key: ToggleKey) => {
    setDraft((current) => ({ ...current, [key]: !current[key] }));
  };

  const toggleCuisine = (cuisine: string) => {
    setDraft((current) => ({
      ...current,
      cuisines: current.cuisines.includes(cuisine)
        ? current.cuisines.filter((item) => item !== cuisine)
        : [...current.cuisines, cuisine],
    }));
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { paddingTop: insets.top + 4 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <IconButton
          icon="arrow-back"
          size={40}
          variant="glass"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
        />
        <AppText style={styles.headerTitle}>SEARCH</AppText>
        <IconButton
          icon="options-outline"
          size={40}
          variant={filterCount > 0 ? 'accent' : 'glass'}
          color={filterCount > 0 ? colors.white : colors.text}
          accessibilityLabel="Filters"
          onPress={openFilters}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={styles.copy}>
          <AppText style={styles.eyebrow}>DISCOVER WITH INTENT</AppText>
          <SerifText size={46} lineHeight={47}>
            What are you in the{' '}
            <SerifText size={46} italic color={colors.accentHot}>mood</SerifText> for?
          </SerifText>
        </View>

        <View style={styles.destinationCard}>
          <View style={styles.destinationIcon}>
            <Ionicons name="navigate" size={17} color={colors.accent} />
          </View>
          <View style={styles.destinationCopy}>
            <AppText style={styles.destinationLabel}>SEARCHING AROUND</AppText>
            <AppText style={styles.destinationTitle}>{location.area}</AppText>
          </View>
          <Chip label="Change" size="sm" onPress={() => router.push('/location')} />
        </View>

        <View style={styles.searchWrap}>
          <SearchBar
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => runSearch()}
            placeholder="Restaurants, cafés, dishes or a vibe"
            filterCount={filterCount}
            onFilter={openFilters}
            autoFocus={!params.filters && !params.category}
            rightLabel={query ? 'Clear' : undefined}
            onRightPress={() => setQuery('')}
          />
        </View>

        {placeMatches.length > 0 ? (
          <View style={styles.placeMatches}>
            <AppText variant="label" style={styles.miniLabel}>
              Places
            </AppText>
            {placeMatches.map((place) => (
              <Button
                key={place.id}
                label={place.area}
                icon="location-outline"
                iconPosition="left"
                variant="ghost"
                size="sm"
                onPress={() => choosePlace(place)}
                style={styles.placeButton}
              />
            ))}
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sortRow}>
          {SORTS.map((sort) => (
            <Chip
              key={sort.key}
              label={sort.label}
              active={filters.sort === sort.key}
              size="sm"
              onPress={() => changeSort(sort.key)}
            />
          ))}
        </ScrollView>

        <View style={styles.resultHeader}>
          <View style={styles.resultCopy}>
            <AppText variant="h3" style={styles.resultTitle}>
              {businessError
                ? 'Search unavailable'
                : loading
                  ? 'Searching…'
                  : `${pluralize(results.length, 'place')} found`}
            </AppText>
            <AppText style={styles.resultHint}>
              {allCities ? 'Across Panchkula, Chandigarh & Mohali' : `Near ${location.label}`}
            </AppText>
          </View>
          {allCities ? (
            <Chip label="Nearby only" size="sm" active onPress={() => setAllCities(false)} />
          ) : null}
        </View>

        {businessError ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Could not load places"
            message={`${businessError} Check your connection and try again.`}
            actionLabel="Try again"
            onAction={() => {
              void reload();
            }}
          />
        ) : loading ? (
          <View style={styles.skeletonList}>
            {[1, 2, 3, 4].map((item) => (
              <View key={item} style={styles.skeletonRow}>
                <Skeleton width={88} height={92} borderRadius={16} />
                <View style={styles.skeletonCopy}>
                  <Skeleton width="70%" height={14} />
                  <Skeleton width="45%" height={10} />
                  <Skeleton width="60%" height={10} />
                </View>
              </View>
            ))}
          </View>
        ) : results.length > 0 ? (
          <View style={styles.list}>
            {results.map((business) => (
              <BusinessCard key={business.id} business={business} variant="compact" />
            ))}
          </View>
        ) : (
          <EmptyState
            icon="search-outline"
            title="Nothing in this radius"
            message={`We couldn't find a match around ${location.label}. Try fewer filters, a different destination, or look slightly further.`}
            actionLabel={allCities ? 'Clear filters' : 'Include nearby cities'}
            onAction={() => {
              if (allCities) {
                const reset = defaultFilters();
                setFilters(reset);
                setDraft(reset);
                setQuery('');
              } else {
                setAllCities(true);
              }
            }}
          />
        )}

        <View style={styles.demoNote}>
          <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Results are live published venues from RADIUS. Search matches name, cuisine, category,
            neighbourhood and city.
          </AppText>
        </View>
      </ScrollView>

      <BottomSheet
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Filter your radius"
        subtitle={`${activeFilterCount(draft)} active · results follow ${location.label}`}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={styles.sheetScroll}
          contentContainerStyle={styles.sheetContent}>
          <FilterGroup title="Category">
            <View style={styles.wrapRow}>
              <Chip
                label="All"
                size="sm"
                active={draft.category === 'all'}
                onPress={() => setDraft((current) => ({ ...current, category: 'all' }))}
              />
              {CATEGORIES.map((category) => (
                <Chip
                  key={category.id}
                  label={category.name}
                  size="sm"
                  active={draft.category === category.id}
                  onPress={() =>
                    setDraft((current) => ({ ...current, category: category.id as CategoryId }))
                  }
                />
              ))}
            </View>
          </FilterGroup>

          <FilterGroup title="Budget per two">
            <View style={styles.wrapRow}>
              {BUDGETS.map((budget) => (
                <Chip
                  key={budget}
                  label={budget}
                  size="sm"
                  active={draft.budget === budget}
                  onPress={() =>
                    setDraft((current) => ({
                      ...current,
                      budget: current.budget === budget ? null : budget,
                    }))
                  }
                />
              ))}
            </View>
          </FilterGroup>

          <FilterGroup title="Cuisine">
            <View style={styles.wrapRow}>
              {CUISINES.map((cuisine) => (
                <Chip
                  key={cuisine}
                  label={cuisine}
                  size="sm"
                  active={draft.cuisines.includes(cuisine)}
                  onPress={() => toggleCuisine(cuisine)}
                />
              ))}
            </View>
          </FilterGroup>

          <FilterGroup title="Facilities">
            <View style={styles.wrapRow}>
              {FILTER_TOGGLES.filter((toggle) =>
                ['vegetarian', 'parking', 'wifi', 'reservations'].includes(toggle.key),
              ).map((toggle) => (
                <Chip
                  key={toggle.key}
                  label={toggle.label}
                  size="sm"
                  active={Boolean(draft[toggle.key])}
                  onPress={() => toggleDraft(toggle.key)}
                />
              ))}
            </View>
          </FilterGroup>

          <FilterGroup title="The vibe">
            <View style={styles.wrapRow}>
              {VIBES.map((vibe) => (
                <Chip
                  key={vibe.key}
                  label={vibe.label}
                  size="sm"
                  active={Boolean(draft[vibe.key])}
                  onPress={() => toggleDraft(vibe.key)}
                />
              ))}
            </View>
          </FilterGroup>

          <FilterGroup title="Only show">
            <View style={styles.wrapRow}>
              <Chip
                label="Open now"
                size="sm"
                active={draft.openNow}
                onPress={() => toggleDraft('openNow')}
              />
              <Chip
                label="Takes reservations"
                size="sm"
                active={draft.reservations}
                onPress={() => toggleDraft('reservations')}
              />
            </View>
          </FilterGroup>

          <View style={styles.sheetActions}>
            <Button label="Reset" variant="ghost" size="sm" onPress={resetFilters} style={styles.reset} />
            <Button
              label={`Show ${activeFilterCount(draft) > 0 ? 'filtered' : 'all'} places`}
              icon="arrow-forward"
              size="sm"
              onPress={applyFilters}
              style={styles.apply}
            />
          </View>
        </ScrollView>
      </BottomSheet>
    </KeyboardAvoidingView>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.filterGroup}>
      <AppText variant="label" style={styles.filterLabel}>
        {title}
      </AppText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerTitle: {
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 21,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.text,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: 8,
  },
  content: {
    paddingTop: 16,
  },
  copy: {
    paddingHorizontal: spacing.lg,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.7,
    color: colors.accent,
    marginBottom: 12,
  },
  destinationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: spacing.lg,
    marginTop: 20,
    padding: 12,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  destinationIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  destinationCopy: {
    flex: 1,
    gap: 2,
  },
  destinationLabel: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.2,
    color: colors.textMuted,
  },
  destinationTitle: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.text,
  },
  searchWrap: {
    paddingHorizontal: spacing.lg,
    marginTop: 12,
  },
  placeMatches: {
    paddingHorizontal: spacing.lg,
    paddingTop: 14,
    gap: 6,
  },
  miniLabel: {
    color: colors.textMuted,
    fontSize: 8.5,
  },
  placeButton: {
    alignSelf: 'flex-start',
  },
  sortRow: {
    gap: 7,
    paddingHorizontal: spacing.lg,
    paddingTop: 16,
    paddingBottom: 2,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginTop: 24,
    marginBottom: 12,
    gap: 10,
  },
  resultCopy: {
    flex: 1,
    gap: 3,
  },
  resultTitle: {
    fontSize: 18,
  },
  resultHint: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    color: colors.textMuted,
  },
  list: {
    gap: 9,
    paddingHorizontal: spacing.lg,
  },
  skeletonList: {
    paddingHorizontal: spacing.lg,
    gap: 9,
  },
  skeletonRow: {
    flexDirection: 'row',
    gap: 12,
    padding: 11,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceSoft,
  },
  skeletonCopy: {
    flex: 1,
    gap: 8,
    justifyContent: 'center',
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 30,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  demoText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    color: colors.textMuted,
  },
  sheetScroll: {
    maxHeight: 560,
  },
  sheetContent: {
    paddingBottom: 8,
  },
  filterGroup: {
    marginBottom: 22,
    gap: 11,
  },
  filterLabel: {
    color: colors.textMuted,
    fontSize: 9,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  sheetActions: {
    flexDirection: 'row',
    gap: 9,
    marginTop: 2,
  },
  reset: {
    flex: 1,
  },
  apply: {
    flex: 2,
  },
});
