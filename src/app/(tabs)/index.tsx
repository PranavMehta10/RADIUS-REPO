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
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DestinationSearchBar } from '@/components/explore/DestinationSearchBar';
import { EditorialFeature } from '@/components/explore/EditorialFeature';
import { EventCard } from '@/components/explore/EventCard';
import { OfferBanner } from '@/components/explore/OfferBanner';
import { PopularCard } from '@/components/explore/PopularCard';
import { AppText } from '@/components/ui/AppText';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Skeleton } from '@/components/ui/Skeleton';
import { Wordmark } from '@/components/ui/Wordmark';
import { useToast } from '@/components/ui/Toast';
import { BUSINESSES, getBusiness } from '@/data/businesses';
import { EVENTS } from '@/data/posts';
import { useApp } from '@/lib/AppContext';
import { distanceKm } from '@/lib/utils';
import { colors, fonts, layout, radii, spacing } from '@/theme';
import type { CategoryId } from '@/types';

const EXPLORE_CATEGORIES: { id: CategoryId | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'restaurants', label: 'Restaurants' },
  { id: 'cafes', label: 'Cafés' },
  { id: 'bars', label: 'Nightlife' },
  { id: 'concerts', label: 'Events' },
  { id: 'activities', label: 'Activities' },
  { id: 'entertainment', label: 'Entertainment' },
  { id: 'workshops', label: 'Workshops' },
];

export default function ExploreScreen() {
  const { location, hydrated, profile, preferences, recentlyViewedIds } = useApp();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeCategory, setActiveCategory] = useState<CategoryId | 'all'>('all');
  const [fade] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const timer = setTimeout(() => setLoading(false), 520);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (loading) return;
    Animated.timing(fade, {
      toValue: 1,
      duration: 380,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [fade, loading]);

  const nearby = useMemo(
    () =>
      BUSINESSES.filter((business) =>
        activeCategory === 'all'
          ? true
          : business.categoryId === activeCategory ||
            (activeCategory === 'concerts' &&
              ['concerts', 'comedy', 'movies'].includes(business.categoryId)),
      )
        .map((business) => ({ business, distance: distanceKm(business, location) }))
        .sort((a, b) => a.distance - b.distance),
    [activeCategory, location],
  );

  const popular = nearby.slice(0, 8);

  const trending = useMemo(
    () =>
      BUSINESSES.filter((business) => business.trending || business.hiddenGem)
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 8),
    [],
  );

  const featured = useMemo(
    () => BUSINESSES.find((business) => business.featured) ?? BUSINESSES[0],
    [],
  );

  const supporting = useMemo(
    () =>
      BUSINESSES.filter(
        (business) =>
          business.id !== featured.id &&
          ['restaurants', 'cafes', 'bars', 'activities'].includes(business.categoryId),
      ).slice(0, 6),
    [featured.id],
  );

  const recentlyViewed = useMemo(
    () =>
      recentlyViewedIds
        .map((id) => getBusiness(id))
        .filter((business): business is NonNullable<typeof business> => Boolean(business))
        .slice(0, 8),
    [recentlyViewedIds],
  );

  const offerPick = useMemo(() => {
    const source =
      BUSINESSES.find((business) => business.hiddenGem && business.offers.length > 0) ??
      BUSINESSES.find((business) => business.offers.length > 0) ??
      featured;
    return { business: source, offer: source.offers[0] };
  }, [featured]);

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
      showToast('Recommendations refreshed', 'success');
    }, 900);
  };

  if (loading || !hydrated) {
    return <ExploreSkeleton />;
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
        contentContainerStyle={{ paddingBottom: layout.tabBarContentInset + 28 }}>
        <Animated.View style={{ opacity: fade }}>
          <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 14) + 2 }]}>
            <Wordmark size="sm" />
            <View style={styles.topActions}>
              <View style={styles.notificationWrap}>
                <IconButton
                  icon="notifications-outline"
                  size={38}
                  iconSize={17}
                  variant="glass"
                  accessibilityLabel="Notifications"
                  onPress={() => router.push('/notifications')}
                />
                {preferences.notifications ? <View style={styles.notificationDot} /> : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open your profile, ${profile.name}`}
                onPress={() => router.push('/profile')}
                style={styles.avatarWrap}>
                <ProfileAvatar size={38} />
              </Pressable>
            </View>
          </View>

          <View style={styles.searchWrap}>
            <DestinationSearchBar />
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pillsRow}>
            {EXPLORE_CATEGORIES.map((category) => (
              <Chip
                key={category.id}
                label={category.label}
                size="sm"
                active={activeCategory === category.id}
                onPress={() => setActiveCategory(category.id)}
              />
            ))}
          </ScrollView>

          <View style={styles.section}>
            <SectionHeader
              compact
              title="Popular near you"
              actionLabel="See all"
              onAction={() => router.push('/search')}
            />
            {popular.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.rail}>
                {popular.map(({ business }) => (
                  <PopularCard key={business.id} business={business} width={236} height={310} />
                ))}
              </ScrollView>
            ) : (
              <View style={styles.emptyRail}>
                <AppText style={styles.emptyRailText}>
                  Nothing in that category near {location.area} yet.
                </AppText>
              </View>
            )}
          </View>

          <View style={styles.section}>
            <SectionHeader
              compact
              title="Featured experiences"
              actionLabel="See all"
              onAction={() => router.push('/search')}
            />
            <EditorialFeature business={featured} supporting={supporting} />
          </View>

          {offerPick.offer ? (
            <View style={styles.section}>
              <SectionHeader compact title="Special offers" />
              <OfferBanner
                title={offerPick.offer.title}
                detail={offerPick.offer.detail}
                badge={offerPick.offer.badge ?? 'DEMO OFFER'}
                businessId={offerPick.business.id}
              />
            </View>
          ) : null}

          <View style={styles.section}>
            <SectionHeader
              compact
              title="Trending places"
              actionLabel="See all"
              onAction={() => router.push('/search?sort=popularity')}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.rail}>
              {trending.map((business) => (
                <PopularCard
                  key={business.id}
                  business={business}
                  width={206}
                  height={264}
                  compact
                />
              ))}
            </ScrollView>
          </View>

          {recentlyViewed.length > 0 ? (
            <View style={styles.section}>
              <SectionHeader
                compact
                title="Recently explored"
                actionLabel="See all"
                onAction={() => router.push('/me/saved')}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.rail}>
                {recentlyViewed.map((business) => (
                  <PopularCard
                    key={business.id}
                    business={business}
                    width={206}
                    height={264}
                    compact
                  />
                ))}
              </ScrollView>
            </View>
          ) : null}

          <View style={styles.section}>
            <SectionHeader
              compact
              title="Upcoming events"
              actionLabel="See all"
              onAction={() => router.push('/search?category=concerts')}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.rail}>
              {EVENTS.map((event) => (
                <EventCard key={event.id} event={event} width={258} />
              ))}
            </ScrollView>
          </View>

          <View style={styles.demoNote}>
            <Ionicons name="sparkles-outline" size={14} color={colors.textMuted} />
            <AppText style={styles.demoText}>
              A demonstration experience. Places, reviews, offers and availability are sample data — no
              live bookings or payments.
            </AppText>
          </View>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

function ExploreSkeleton() {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 14) + 2 }]}>
      <View style={styles.topBar}>
        <Wordmark size="sm" />
        <Skeleton width={38} height={38} borderRadius={19} />
      </View>
      <View style={styles.skeletonBody}>
        <Skeleton height={54} borderRadius={27} />
        <View style={styles.skeletonChips}>
          {[86, 96, 78, 88].map((width, index) => (
            <Skeleton key={index} width={width} height={32} borderRadius={16} />
          ))}
        </View>
        <Skeleton width={140} height={16} borderRadius={6} style={{ marginTop: 26 }} />
        <View style={styles.skeletonRow}>
          {[236, 236, 236].map((width, index) => (
            <Skeleton key={index} width={width} height={310} borderRadius={28} />
          ))}
        </View>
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
    paddingBottom: 14,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  notificationWrap: {
    position: 'relative',
  },
  notificationDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.accentHot,
    borderWidth: 1.5,
    borderColor: colors.background,
  },
  avatarWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  searchWrap: {
    paddingBottom: 4,
  },
  pillsRow: {
    gap: 7,
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    paddingBottom: 4,
  },
  section: {
    marginTop: 26,
    gap: 12,
  },
  rail: {
    gap: 11,
    paddingHorizontal: spacing.lg,
    paddingVertical: 2,
  },
  emptyRail: {
    marginHorizontal: spacing.lg,
    padding: 18,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  emptyRailText: {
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
    marginTop: 30,
    padding: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  demoText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    color: colors.textMuted,
  },
  skeletonBody: {
    paddingHorizontal: spacing.lg,
    paddingTop: 14,
  },
  skeletonChips: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    overflow: 'hidden',
  },
  skeletonRow: {
    flexDirection: 'row',
    gap: 11,
    marginTop: 14,
    overflow: 'hidden',
  },
});
