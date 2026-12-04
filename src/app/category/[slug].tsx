import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BusinessCard } from '@/components/business/BusinessCard';
import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { CATEGORIES } from '@/data/places';
import { useApp } from '@/lib/AppContext';
import {
  defaultFilters,
  filterBusinesses,
  pluralize,
} from '@/lib/utils';
import { usePublishedBusinesses } from '@/lib/usePublicBusiness';
import { colors, fonts, radii, spacing } from '@/theme';
import type { SearchFilters } from '@/types';

const SORTS = [
  { key: 'recommended', label: 'Recommended' },
  { key: 'distance', label: 'Nearest' },
  { key: 'rating', label: 'Top rated' },
  { key: 'popularity', label: 'Popular' },
] as const;

type SortKey = SearchFilters['sort'];

export default function CategoryScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const insets = useSafeAreaInsets();
  const { location } = useApp();
  const slug = typeof params.slug === 'string' ? params.slug : undefined;
  const category = CATEGORIES.find((item) => item.id === slug);
  const { businesses, loading, error: businessError, reload } = usePublishedBusinesses();
  const [sort, setSort] = useState<SortKey>('recommended');
  const [openNow, setOpenNow] = useState(false);
  const [allCities, setAllCities] = useState(false);

  // The live published catalogue is filtered in memory; only venues whose
  // category matches this screen's slug are listed.
  const visible = useMemo(() => {
    if (!category) return [];
    const filters: SearchFilters = {
      ...defaultFilters(),
      category: category.id,
      sort,
      openNow,
    };
    const filtered = filterBusinesses(businesses, location, filters, '');
    return allCities ? filtered : filtered.filter((business) => business.city === location.city);
  }, [allCities, businesses, category, location, openNow, sort]);

  if (!category) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 60 }]}>
        <EmptyState
          icon="grid-outline"
          title="Category not found"
          message="This collection may have moved. Browse all categories and pick another way to spend the day."
          actionLabel="Browse categories"
          onAction={() => router.replace('/categories')}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 44 }}>
        <View style={styles.hero}>
          <Image source={category.image} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
          <LinearGradient
            colors={['rgba(4,2,3,0.62)', 'rgba(4,2,3,0.08)', 'rgba(6,4,5,0.6)', 'rgba(8,8,8,0.99)']}
            locations={[0, 0.3, 0.64, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.heroTop, { paddingTop: insets.top + 4 }]}>
            <IconButton
              icon="arrow-back"
              size={42}
              iconSize={19}
              accessibilityLabel="Go back"
              onPress={() => router.back()}
            />
            <IconButton
              icon="search-outline"
              size={42}
              iconSize={19}
              accessibilityLabel="Search"
              onPress={() => router.push('/search')}
            />
          </View>
          <View style={styles.heroContent}>
            <View style={styles.heroPill}>
              <View style={styles.heroDot} />
              <AppText style={styles.heroPillText}>
                {loading ? 'FINDING PLACES' : `${pluralize(visible.length, 'PLACE').toUpperCase()}`} ·{' '}
                {location.city.toUpperCase()}
              </AppText>
            </View>
            <AppText style={styles.heroEyebrow}>{category.eyebrow.toUpperCase()}</AppText>
            <SerifText size={44} lineHeight={46} style={styles.heroTitle}>
              {category.name}
            </SerifText>
            <AppText style={styles.heroDescription}>{category.description}</AppText>
          </View>
        </View>

        <View style={styles.toolbar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.sortRow}>
            {SORTS.map((item) => (
              <Chip
                key={item.key}
                label={item.label}
                size="sm"
                active={sort === item.key}
                onPress={() => setSort(item.key)}
              />
            ))}
            <View style={styles.toolbarDivider} />
            <Chip
              label="Open now"
              icon="time-outline"
              size="sm"
              active={openNow}
              onPress={() => setOpenNow((current) => !current)}
            />
          </ScrollView>
        </View>

        <View style={styles.resultHeader}>
          <View style={styles.resultCopy}>
            <AppText style={styles.resultTitle}>
              {businessError
                ? 'Places unavailable'
                : loading
                  ? 'Gathering places…'
                  : pluralize(visible.length, 'place')}
            </AppText>
            <AppText style={styles.resultHint}>
              {allCities
                ? 'Across Panchkula, Chandigarh & Mohali'
                : `Near ${location.label} · ${category.name.toLowerCase()}`}
            </AppText>
          </View>
          <PressablePill
            label={allCities ? 'Nearby only' : 'All cities'}
            active={allCities}
            onPress={() => setAllCities((current) => !current)}
          />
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
          <View style={styles.list}>
            {[1, 2, 3, 4].map((item) => (
              <View key={item} style={styles.skeletonRow}>
                <Skeleton width={88} height={92} borderRadius={16} />
                <View style={styles.skeletonCopy}>
                  <Skeleton width="72%" height={14} />
                  <Skeleton width="46%" height={10} />
                  <Skeleton width="62%" height={10} />
                </View>
              </View>
            ))}
          </View>
        ) : visible.length > 0 ? (
          <View style={styles.list}>
            {visible.map((business) => (
              <BusinessCard key={business.id} business={business} variant="compact" />
            ))}
          </View>
        ) : (
          <EmptyState
            icon="compass-outline"
            title="A little further out"
            message={`There is nothing in this category around ${location.label} right now. Try including the nearby cities.`}
            actionLabel={allCities ? 'Clear open-now filter' : 'Include nearby cities'}
            onAction={() => {
              if (allCities) setOpenNow(false);
              else setAllCities(true);
            }}
          />
        )}

        <View style={styles.prompt}>
          <View style={styles.promptIcon}>
            <Ionicons name="sparkles" size={19} color={colors.white} />
          </View>
          <View style={styles.promptCopy}>
            <AppText style={styles.promptEyebrow}>NOT QUITE IT?</AppText>
            <SerifText size={25} style={styles.promptTitle}>
              Search the whole city instead.
            </SerifText>
            <AppText style={styles.promptText}>
              Combine budget, cuisine, facilities and mood to narrow your radius.
            </AppText>
          </View>
          <Button
            label="Search"
            icon="search-outline"
            size="sm"
            onPress={() =>
              router.push({ pathname: '/search', params: { category: category.id } })
            }
          />
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            This collection lists live published venues from RADIUS. Ratings, counts and distances
            come from the current listing data.
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

function PressablePill({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Chip label={label} size="sm" active={active} onPress={onPress} />
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  hero: {
    height: 390,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  heroTop: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroContent: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: 22,
  },
  heroPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(8,8,8,0.5)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 11,
  },
  heroDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  heroPillText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.text,
  },
  heroEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.6,
    color: colors.accent,
    marginBottom: 4,
  },
  heroTitle: {
    color: colors.white,
  },
  heroDescription: {
    marginTop: 6,
    fontFamily: fonts.medium,
    fontSize: 12,
    color: colors.textSecondary,
  },
  toolbar: {
    marginTop: 4,
  },
  sortRow: {
    gap: 7,
    paddingHorizontal: spacing.lg,
    paddingTop: 16,
    alignItems: 'center',
  },
  toolbarDivider: {
    width: 1,
    height: 20,
    backgroundColor: colors.border,
    marginHorizontal: 2,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: spacing.lg,
    marginTop: 24,
    marginBottom: 12,
  },
  resultCopy: {
    flex: 1,
    gap: 3,
  },
  resultTitle: {
    fontFamily: fonts.bold,
    fontSize: 18,
    letterSpacing: -0.4,
    color: colors.text,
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
  prompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: spacing.lg,
    marginTop: 28,
    padding: 15,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.2)',
    backgroundColor: colors.accentFaint,
  },
  promptIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptCopy: {
    flex: 1,
    gap: 2,
  },
  promptEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1,
    color: colors.accent,
  },
  promptTitle: {
    color: colors.text,
  },
  promptText: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 26,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  demoText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
});
