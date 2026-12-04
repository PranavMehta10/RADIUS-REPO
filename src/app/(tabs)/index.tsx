import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PosterCard } from '@/components/poster/PosterCard';
import { AppText } from '@/components/ui/AppText';
import { PillNav } from '@/components/ui/PillNav';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { Skeleton } from '@/components/ui/Skeleton';
import { Wordmark } from '@/components/ui/Wordmark';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/lib/AppContext';
import { usePublishedBusinesses } from '@/lib/usePublicBusiness';
import { distanceKm } from '@/lib/utils';
import { colors, fonts, layout, posters, radii, spacing } from '@/theme';
import type { CategoryId } from '@/types';

type ExploreFilter = CategoryId | 'all' | 'events';

const EXPLORE_FILTERS: { id: ExploreFilter; label: string }[] = [
  { id: 'all', label: 'For you' },
  { id: 'restaurants', label: 'Restaurants' },
  { id: 'cafes', label: 'Cafés' },
  { id: 'bars', label: 'Nightlife' },
  { id: 'events', label: 'Events' },
  { id: 'concerts', label: 'Events' },
  { id: 'activities', label: 'Experiences' },
];

function monthAndDay(date: Date) {
  return {
    day: String(date.getDate()).padStart(2, '0'),
    month: date.toLocaleString('en-IN', { month: 'short' }).toUpperCase(),
    weekday: date.toLocaleString('en-IN', { weekday: 'long' }).toUpperCase(),
  };
}

export default function ExploreScreen() {
  const { location, hydrated, profile, preferences, recentlyViewedIds } = useApp();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { businesses, loading, error: businessError, reload } = usePublishedBusinesses();
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<ExploreFilter>('all');
  const [fade] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (loading) return;
    Animated.timing(fade, {
      toValue: 1,
      duration: 380,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [fade, loading]);

  useEffect(() => {
    // Navigate to Events screen when 'events' filter is selected,
    // reusing the existing Events screen without duplicate listings.
    if (activeFilter === 'events') {
      void router.push('/events');
    }
  }, [activeFilter, router]);

  const screenWidth = Math.min(windowWidth, layout.maxWidth);
  const horizontalPadding = spacing.lg;
  // The hero poster runs almost edge to edge; the next poster peeks in by 44dp.
  const heroWidth = Math.max(240, screenWidth - horizontalPadding - 52);
  const heroHeight = Math.round(heroWidth / posters.heroAspect);
  const railWidth = Math.round(Math.min(182, screenWidth * 0.44));
  const railHeight = Math.round(railWidth / posters.railAspect);

  const filtered = useMemo(
    () =>
      businesses
        .filter((business) =>
          activeFilter === 'all'
            ? true
            : business.categoryId === activeFilter ||
              (activeFilter === 'concerts' &&
                ['concerts', 'comedy', 'movies'].includes(business.categoryId)),
        )
        .map((business) => ({ business, distance: distanceKm(business, location) }))
        .sort((a, b) => a.distance - b.distance),
    [activeFilter, businesses, location],
  );

  const heroPosters = filtered.slice(0, 5);
  const recentlyViewed = useMemo(
    () =>
      recentlyViewedIds
        .map((id) => businesses.find((business) => business.id === id))
        .filter((business): business is NonNullable<typeof business> => Boolean(business))
        .slice(0, 6),
    [businesses, recentlyViewedIds],
  );
  const moreNearby = useMemo(
    () => [...filtered].sort((a, b) => b.business.rating - a.business.rating).slice(0, 8),
    [filtered],
  );

  const today = useMemo(() => monthAndDay(new Date()), []);
  const placeCount = filtered.length;

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await reload();
      showToast('Discoveries refreshed', 'success');
    } catch {
      showToast('Could not refresh places');
    } finally {
      setRefreshing(false);
    }
  };

  if (!hydrated || (loading && businesses.length === 0)) {
    return <ExploreSkeleton heroWidth={heroWidth} heroHeight={heroHeight} topInset={insets.top} />;
  }

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.surface}
          />
        }
        contentContainerStyle={{ paddingBottom: layout.tabBarContentInset + 24 }}>
        <Animated.View style={{ opacity: fade }}>
          <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 14) + 4 }]}>
            <Wordmark size="sm" />
            <View style={styles.topActions}>
              <Pressable
                accessibilityRole="search"
                accessibilityLabel="Search places"
                hitSlop={6}
                onPress={() => router.push('/search')}
                style={({ pressed }) => [styles.searchPill, pressed && styles.pressed]}>
                <Ionicons name="search" size={14} color={colors.text} />
                <AppText style={styles.searchPillLabel}>Search</AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Change destination"
                hitSlop={6}
                onPress={() => router.push('/location')}
                style={({ pressed }) => [styles.iconPill, pressed && styles.pressed]}>
                <Ionicons name="locate-outline" size={16} color={colors.text} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Notifications"
                hitSlop={6}
                onPress={() => router.push('/notifications')}
                style={({ pressed }) => [styles.iconPill, pressed && styles.pressed]}>
                <Ionicons name="notifications-outline" size={16} color={colors.text} />
                {preferences.notifications ? <View style={styles.notificationDot} /> : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open your profile, ${profile.name}`}
                hitSlop={6}
                onPress={() => router.push('/profile')}
                style={styles.avatarWrap}>
                <ProfileAvatar size={34} />
              </Pressable>
            </View>
          </View>

          <View style={styles.pillNav}>
            <PillNav
              items={EXPLORE_FILTERS}
              value={activeFilter}
              onChange={setActiveFilter}
              contentPadding={horizontalPadding}
            />
          </View>

          {/* Oversized editorial date, set in the condensed display face. */}
          <View style={[styles.dateBlock, { paddingHorizontal: horizontalPadding }]}>
            <AppText style={styles.dateWeekday} numberOfLines={1}>
              {today.weekday} · {location.area.toUpperCase()}
            </AppText>
            <View style={styles.dateRow}>
              <AppText style={styles.dateText}>
                {today.day} {today.month}
              </AppText>
              <View style={styles.countPill}>
                <View style={styles.countDot} />
                <AppText style={styles.countText}>
                  {placeCount} {placeCount === 1 ? 'PLACE' : 'PLACES'}
                </AppText>
              </View>
            </View>
          </View>

          {businessError ? (
            <View style={styles.errorCard}>
              <AppText style={styles.errorText}>
                We could not load places right now. Check your connection and try again.
              </AppText>
              <Pressable
                accessibilityRole="button"
                onPress={() => void reload()}
                style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
                <AppText style={styles.retryText}>TRY AGAIN</AppText>
              </Pressable>
            </View>
          ) : null}

          {heroPosters.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              decelerationRate="fast"
              snapToInterval={heroWidth + posters.railGap}
              snapToAlignment="start"
              disableIntervalMomentum
              contentContainerStyle={styles.heroRail}>
              {heroPosters.map(({ business }) => (
                <PosterCard
                  key={business.id}
                  business={business}
                  width={heroWidth}
                  height={heroHeight}
                  size="hero"
                />
              ))}
            </ScrollView>
          ) : (
            <View style={[styles.emptyCard, { marginHorizontal: horizontalPadding }]}>
              <Ionicons name="moon-outline" size={22} color={colors.textMuted} />
              <AppText style={styles.emptyTitle}>Nothing here yet</AppText>
              <AppText style={styles.emptyText}>
                No published places in this filter near {location.area}. Try another category or
                change your destination.
              </AppText>
            </View>
          )}

          {moreNearby.length > 0 ? (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View>
                  <AppText style={styles.sectionEyebrow}>Also worth your night</AppText>
                  <AppText style={styles.sectionTitle}>More nearby</AppText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/search')}
                  hitSlop={8}
                  style={({ pressed }) => [styles.sectionAction, pressed && styles.pressed]}>
                  <AppText style={styles.sectionActionText}>SEE ALL</AppText>
                  <Ionicons name="arrow-forward" size={12} color={colors.textSecondary} />
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                snapToInterval={railWidth + posters.railGap}
                contentContainerStyle={styles.rail}>
                {moreNearby.map(({ business }) => (
                  <PosterCard
                    key={business.id}
                    business={business}
                    width={railWidth}
                    height={railHeight}
                    size="rail"
                  />
                ))}
              </ScrollView>
            </View>
          ) : null}

          {recentlyViewed.length > 0 ? (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View>
                  <AppText style={styles.sectionEyebrow}>Pick up where you left off</AppText>
                  <AppText style={styles.sectionTitle}>Recently explored</AppText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/me/saved')}
                  hitSlop={8}
                  style={({ pressed }) => [styles.sectionAction, pressed && styles.pressed]}>
                  <AppText style={styles.sectionActionText}>SEE ALL</AppText>
                  <Ionicons name="arrow-forward" size={12} color={colors.textSecondary} />
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                snapToInterval={railWidth + posters.railGap}
                contentContainerStyle={styles.rail}>
                {recentlyViewed.map((business) => (
                  <PosterCard
                    key={business.id}
                    business={business}
                    width={railWidth}
                    height={railHeight}
                    size="rail"
                  />
                ))}
              </ScrollView>
            </View>
          ) : null}

          <View style={styles.demoNote}>
            <Ionicons name="sparkles-outline" size={13} color={colors.textMuted} />
            <AppText style={styles.demoText}>
              Venues publish their own places and menus. Availability, offers and event listings
              shown here are still sample data.
            </AppText>
          </View>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

function ExploreSkeleton({
  heroWidth,
  heroHeight,
  topInset,
}: {
  heroWidth: number;
  heroHeight: number;
  topInset: number;
}) {
  return (
    <View style={[styles.root, { paddingTop: Math.max(topInset, 14) + 4 }]}>
      <View style={styles.topBar}>
        <Wordmark size="sm" />
        <Skeleton width={92} height={34} borderRadius={17} />
      </View>
      <View style={styles.skeletonPills}>
        {[74, 92, 64, 78, 66].map((width, index) => (
          <Skeleton key={index} width={width} height={31} borderRadius={16} />
        ))}
      </View>
      <View style={styles.skeletonDate}>
        <Skeleton width={220} height={64} borderRadius={10} />
        <Skeleton width={90} height={14} borderRadius={5} />
      </View>
      <View style={{ paddingHorizontal: spacing.lg, marginTop: 18 }}>
        <Skeleton width={heroWidth} height={heroHeight} borderRadius={radii.poster} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: 12,
    gap: 10,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(16, 16, 16, 0.72)',
  },
  searchPillLabel: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  iconPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(16, 16, 16, 0.72)',
  },
  notificationDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accentHot,
  },
  avatarWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  pressed: {
    opacity: 0.82,
  },
  pillNav: {
    paddingTop: 2,
  },
  dateBlock: {
    paddingTop: 24,
    paddingBottom: 16,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  dateText: {
    fontFamily: fonts.displayBold,
    fontSize: 72,
    lineHeight: 76,
    letterSpacing: -1.4,
    color: colors.text,
    textTransform: 'uppercase',
  },
  dateWeekday: {
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 1.5,
    color: colors.textSecondary,
    marginBottom: 6,
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.accentBorderSoft,
    backgroundColor: colors.accentFaint,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  countDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accentHot,
  },
  countText: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 0.7,
    color: colors.textSecondary,
  },
  heroRail: {
    gap: posters.railGap,
    paddingHorizontal: spacing.lg,
    paddingVertical: 2,
  },
  section: {
    marginTop: 34,
    gap: 14,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    gap: 12,
  },
  sectionEyebrow: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textMuted,
    marginBottom: 3,
  },
  sectionTitle: {
    fontFamily: fonts.display,
    fontSize: 27,
    lineHeight: 29,
    letterSpacing: -0.3,
    color: colors.text,
    textTransform: 'uppercase',
  },
  sectionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingBottom: 4,
  },
  sectionActionText: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1,
    color: colors.textSecondary,
  },
  rail: {
    gap: posters.railGap,
    paddingHorizontal: spacing.lg,
    paddingVertical: 2,
  },
  errorCard: {
    marginHorizontal: spacing.lg,
    marginBottom: 12,
    padding: 16,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.accentBorderSoft,
    backgroundColor: colors.surface,
    gap: 10,
  },
  errorText: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  retry: {
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    backgroundColor: colors.white,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  retryText: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 0.9,
    color: colors.ink,
  },
  emptyCard: {
    borderRadius: radii.poster,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 22,
    alignItems: 'flex-start',
    gap: 6,
  },
  emptyTitle: {
    fontFamily: fonts.display,
    fontSize: 22,
    color: colors.text,
    textTransform: 'uppercase',
    marginTop: 4,
  },
  emptyText: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  demoNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginHorizontal: spacing.lg,
    marginTop: 32,
    paddingTop: 14,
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
  skeletonPills: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.lg,
    overflow: 'hidden',
  },
  skeletonDate: {
    paddingHorizontal: spacing.lg,
    marginTop: 28,
    gap: 12,
  },
});
