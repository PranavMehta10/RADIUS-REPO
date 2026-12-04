import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BusinessCard } from '@/components/business/BusinessCard';
import { AppText, SerifText } from '@/components/ui/AppText';
import { Chip } from '@/components/ui/Chip';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { SearchBar } from '@/components/ui/SearchBar';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Wordmark } from '@/components/ui/Wordmark';
import { CATEGORIES } from '@/data/places';
import { useApp } from '@/lib/AppContext';
import { countBusinessesByCategory } from '@/lib/businessModel';
import { usePublishedBusinesses } from '@/lib/usePublicBusiness';
import { colors, fonts, layout, radii, spacing } from '@/theme';
import type { Category } from '@/types';

const MOODS = [
  { label: 'Date night', icon: 'heart-outline' as const },
  { label: 'Family-friendly', icon: 'people-outline' as const },
  { label: 'Work-friendly', icon: 'laptop-outline' as const },
  { label: 'Rooftop', icon: 'partly-sunny-outline' as const },
  { label: 'Live music', icon: 'musical-notes-outline' as const },
  { label: 'Hidden gem', icon: 'diamond-outline' as const },
];

export default function CategoriesScreen() {
  const insets = useSafeAreaInsets();
  const { location } = useApp();
  const featured = CATEGORIES[0];
  const rest = CATEGORIES.slice(1);
  const { businesses, loading, error, reload } = usePublishedBusinesses();

  // Same live catalogue and city scope as the category pages, so a tile's
  // count always equals what its page lists.
  const counts = useMemo(
    () => countBusinessesByCategory(businesses, location.city),
    [businesses, location.city],
  );

  const curated = businesses
    .filter(
      (business) => business.city === location.city && (business.trending || business.newcomer),
    )
    .slice(0, 5);

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: Math.max(insets.top, 14) + 4,
          paddingBottom: layout.tabBarContentInset + 24,
        }}>
        <View style={styles.topBar}>
          <Wordmark size="sm" />
          <View style={styles.radiusPill}>
            <View style={styles.radiusDot} />
            <AppText style={styles.radiusText}>{location.city.toUpperCase()}</AppText>
          </View>
        </View>

        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>FOLLOW YOUR CURIOSITY</AppText>
          <SerifText size={50} lineHeight={50}>
            TWELVE WAYS{'\n'}TO SPEND A <SerifText size={50} italic color={colors.accentHot}>DAY.</SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            From long lunches to late encores. Pick a mood, and we will find the room.
          </AppText>
        </View>

        <View style={styles.searchWrap}>
          <SearchBar placeholder="Search all categories" onPress={() => router.push('/search')} />
        </View>

        <View style={styles.moodWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.moodRow}>
            {MOODS.map((mood) => (
              <Chip
                key={mood.label}
                label={mood.label}
                icon={mood.icon}
                size="sm"
                onPress={() => router.push({ pathname: '/search', params: { q: mood.label } })}
              />
            ))}
          </ScrollView>
        </View>

        <View style={styles.heroCategoryWrap}>
          <CategoryHero
            category={featured}
            count={counts[featured.id] ?? 0}
            loading={loading}
          />
        </View>

        {error ? (
          <View style={styles.countNote}>
            <Ionicons name="cloud-offline-outline" size={14} color={colors.textMuted} />
            <AppText style={styles.countNoteText}>
              Live counts are unavailable right now. Categories still open normally.
            </AppText>
            <Chip
              label="Retry"
              size="sm"
              onPress={() => {
                void reload();
              }}
            />
          </View>
        ) : null}

        <View style={styles.sectionGap}>
          <SectionHeader eyebrow="The full edit" title="Browse everything" />
          <View style={styles.grid}>
            {rest.map((category, index) => (
              <CategoryTile
                key={category.id}
                category={category}
                tall={index % 5 === 0}
                count={counts[category.id] ?? 0}
                loading={loading}
              />
            ))}
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader
            eyebrow="Curated this week"
            title="On our radar"
            subtitle={`New openings and word-of-mouth favourites around ${location.label}.`}
            actionLabel="See all"
            onAction={() => router.push('/search?sort=popularity')}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.horizontalCards}>
            {curated.map((business) => (
              <BusinessCard key={business.id} business={business} variant="wide" width={248} />
            ))}
          </ScrollView>
        </View>

        <View style={styles.collection}>
          <LinearGradient
            colors={['rgba(208,0,50,0.15)', 'rgba(208,0,50,0.02)']}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.collectionIcon}>
            <Ionicons name="sparkles" size={20} color={colors.white} />
          </View>
          <AppText style={styles.collectionEyebrow}>THE RADIUS EDIT</AppText>
          <SerifText size={28} style={styles.collectionTitle}>
            Not sure where to start?
          </SerifText>
          <AppText style={styles.collectionText}>
            Tell us the occasion, the budget and the vibe. Our sample recommendation engine will do
            the rest.
          </AppText>
          <Chip
            label="Find my place"
            icon="arrow-forward"
            variant="accent"
            onPress={() => router.push('/search')}
            style={styles.collectionCta}
          />
        </View>
      </ScrollView>
    </View>
  );
}

function CategoryHero({
  category,
  count,
  loading,
}: {
  category: Category;
  count: number;
  loading: boolean;
}) {
  const countLabel = loading ? '—' : `${count} ${count === 1 ? 'PLACE' : 'PLACES'}`;
  return (
    <ScalePressable
      onPress={() => router.push({ pathname: '/category/[slug]', params: { slug: category.id } })}
      scaleTo={0.985}
      style={styles.heroCard}
      accessibilityRole="button"
      accessibilityLabel={`${category.name}, ${loading ? 'loading places' : `${count} places`}`}>
      <Image source={category.image} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
      <LinearGradient
        colors={['rgba(8,8,8,0.02)', 'rgba(8,8,8,0.35)', 'rgba(6,4,5,0.95)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.heroCardTop}>
        <View style={styles.heroTag}>
          <AppText style={styles.heroTagText}>MOST EXPLORED</AppText>
        </View>
        <View style={styles.heroCount}>
          <AppText style={styles.heroCountText}>{countLabel}</AppText>
        </View>
      </View>
      <View style={styles.heroCardContent}>
        <AppText style={styles.heroCardEyebrow}>{category.eyebrow.toUpperCase()}</AppText>
        <SerifText size={38} style={styles.heroCardTitle}>
          {category.name}
        </SerifText>
        <View style={styles.heroCardFooter}>
          <AppText style={styles.heroCardDescription}>{category.description}</AppText>
          <View style={styles.heroArrow}>
            <Ionicons name="arrow-forward" size={15} color={colors.white} />
          </View>
        </View>
      </View>
    </ScalePressable>
  );
}

function CategoryTile({
  category,
  tall,
  count,
  loading,
}: {
  category: Category;
  tall: boolean;
  count: number;
  loading: boolean;
}) {
  return (
    <ScalePressable
      onPress={() => router.push({ pathname: '/category/[slug]', params: { slug: category.id } })}
      scaleTo={0.98}
      style={[styles.tile, tall && styles.tileTall]}
      accessibilityRole="button"
      accessibilityLabel={`${category.name}, ${loading ? 'loading places' : `${count} places`}`}>
      <Image source={category.image} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
      <LinearGradient
        colors={['rgba(8,8,8,0.05)', 'rgba(6,4,5,0.88)']}
        locations={[0.2, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.tileTop}>
        <AppText style={styles.tileCount}>{loading ? '—' : count}</AppText>
      </View>
      <View style={styles.tileCopy}>
        <AppText style={styles.tileEyebrow}>{category.eyebrow.toUpperCase()}</AppText>
        <AppText style={styles.tileTitle}>{category.name}</AppText>
        <View style={styles.tileFooter}>
          <AppText style={styles.tileDescription} numberOfLines={1}>
            {category.description}
          </AppText>
          <Ionicons name="arrow-forward" size={13} color={colors.textSecondary} />
        </View>
      </View>
    </ScalePressable>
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
  },
  radiusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  radiusDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  radiusText: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 1.1,
    color: colors.textMuted,
  },
  hero: {
    paddingHorizontal: spacing.lg,
    paddingTop: 26,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.7,
    color: colors.accent,
    marginBottom: 12,
  },
  lede: {
    marginTop: 12,
    maxWidth: 370,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  searchWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: 22,
  },
  moodWrap: {
    marginTop: 13,
  },
  moodRow: {
    gap: 7,
    paddingHorizontal: spacing.lg,
  },
  heroCategoryWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: 22,
  },
  heroCard: {
    height: 300,
    borderRadius: radii.xl + 2,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  heroCardTop: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroTag: {
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  heroTagText: {
    fontFamily: fonts.extrabold,
    fontSize: 7.5,
    letterSpacing: 1,
    color: colors.white,
  },
  heroCount: {
    backgroundColor: 'rgba(8,8,8,0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  heroCountText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.text,
  },
  heroCardContent: {
    position: 'absolute',
    left: 18,
    right: 18,
    bottom: 18,
  },
  heroCardEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.4,
    color: colors.accent,
    marginBottom: 4,
  },
  heroCardTitle: {
    color: colors.white,
  },
  heroCardFooter: {
    marginTop: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  heroCardDescription: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textSecondary,
    flex: 1,
  },
  heroArrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.lg,
    marginTop: 18,
    padding: 10,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  countNoteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  sectionGap: {
    marginTop: 34,
    gap: 14,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingHorizontal: spacing.lg,
  },
  tile: {
    width: '48.5%',
    height: 196,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  tileTall: {
    height: 236,
  },
  tileTop: {
    position: 'absolute',
    top: 11,
    right: 11,
  },
  tileCount: {
    overflow: 'hidden',
    borderRadius: 9,
    paddingHorizontal: 7,
    paddingVertical: 4,
    backgroundColor: 'rgba(8,8,8,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    fontFamily: fonts.bold,
    fontSize: 8,
    color: colors.text,
  },
  tileCopy: {
    position: 'absolute',
    left: 13,
    right: 12,
    bottom: 12,
  },
  tileEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1.1,
    color: colors.accent,
    marginBottom: 2,
  },
  tileTitle: {
    fontFamily: fonts.bold,
    fontSize: 16,
    letterSpacing: -0.3,
    color: colors.white,
  },
  tileFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 3,
  },
  tileDescription: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textSecondary,
  },
  horizontalCards: {
    gap: 12,
    paddingHorizontal: spacing.lg,
  },
  collection: {
    marginHorizontal: spacing.lg,
    marginTop: 36,
    padding: 22,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.22)',
    overflow: 'hidden',
  },
  collectionIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  collectionEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.4,
    color: colors.accent,
    marginBottom: 6,
  },
  collectionTitle: {
    color: colors.text,
  },
  collectionText: {
    marginTop: 6,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17.5,
    color: colors.textSecondary,
    maxWidth: 330,
  },
  collectionCta: {
    alignSelf: 'flex-start',
    marginTop: 16,
  },
});
