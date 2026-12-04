import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { MetaPill } from '@/components/ui/MetaPill';
import { useApp } from '@/lib/AppContext';
import { costValueLabel } from '@/lib/businessModel';
import { CARD_ROLE, distanceKm, formatDistance } from '@/lib/utils';
import { colors, fonts, radii, shadows } from '@/theme';
import type { Business } from '@/types';

interface PosterCardProps {
  business: Business;
  width: number;
  height: number;
  /** Hero posters get the larger title and the editorial metadata row. */
  size?: 'hero' | 'rail';
}

/**
 * The cinematic poster: a tall portrait photograph with a soft bottom scrim,
 * floating metadata pills and a condensed title.
 *
 * Every poster in RADIUS is this component, so image ratio, scrim depth, pill
 * placement and type scale stay identical across Explore, category pages and
 * the nested rails.
 */
export function PosterCard({ business, width, height, size = 'hero' }: PosterCardProps) {
  const { location, isBusinessSaved, toggleSavedBusiness, haptic } = useApp();
  const saved = isBusinessSaved(business.id);
  const distance = formatDistance(distanceKm(business, location));
  const hero = size === 'hero';

  const open = () => router.push({ pathname: '/business/[id]', params: { id: business.id } });

  const toggleSave = () => {
    toggleSavedBusiness(business.id);
    haptic();
  };

  return (
    <Pressable
      accessibilityRole={CARD_ROLE}
      accessibilityLabel={`${business.name}, ${business.categoryLabel}`}
      onPress={open}
      style={({ pressed }) => [styles.card, { width, height }, pressed && styles.pressed]}>
      <Image
        source={business.cover}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={340}
      />

      {/* Soft top wash keeps the pills legible without flattening the photo. */}
      <LinearGradient
        colors={['rgba(5,4,4,0.42)', 'rgba(5,4,4,0.02)', 'rgba(5,4,4,0)']}
        locations={[0, 0.32, 0.6]}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(4,3,3,0)', 'rgba(4,3,3,0.55)', 'rgba(4,3,3,0.94)']}
        locations={[0, 0.52, 1]}
        style={styles.scrim}
      />

      <View style={styles.topRow}>
        <MetaPill label={business.categoryLabel} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={saved ? 'Remove from saved' : 'Save place'}
          onPress={toggleSave}
          hitSlop={8}
          style={({ pressed }) => [styles.save, pressed && styles.pressed]}>
          <Ionicons
            name={saved ? 'bookmark' : 'bookmark-outline'}
            size={15}
            color={saved ? colors.accentHot : colors.white}
          />
        </Pressable>
      </View>

      <View style={styles.bottom}>
        <AppText
          numberOfLines={2}
          style={[styles.title, hero ? styles.titleHero : styles.titleRail]}>
          {business.name}
        </AppText>
        <AppText numberOfLines={1} style={styles.subtitle}>
          {business.cuisine}
        </AppText>

        <View style={styles.pillRow}>
          <MetaPill
            icon="star"
            label={business.rating.toFixed(1)}
            variant="glass"
            tone="amber"
          />
          <MetaPill icon="navigate-outline" label={distance} />
          <MetaPill label={costValueLabel(business)} />
        </View>

        {hero ? (
          <View style={styles.footerRow}>
            <AppText style={styles.footerText} numberOfLines={1}>
              {business.neighborhood.toUpperCase()} · {business.reviewCount}{' '}
              {business.reviewCount === 1 ? 'REVIEW' : 'REVIEWS'}
            </AppText>
            <View style={styles.cta}>
              <AppText style={styles.ctaText}>VIEW</AppText>
              <Ionicons name="arrow-forward" size={12} color={colors.ink} />
            </View>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.poster,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
    ...shadows.card,
  },
  pressed: {
    opacity: 0.94,
    transform: [{ scale: 0.995 }],
  },
  scrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '58%',
  },
  topRow: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  save: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    backgroundColor: 'rgba(8, 8, 8, 0.5)',
  },
  bottom: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    gap: 4,
  },
  title: {
    fontFamily: fonts.display,
    color: colors.white,
    textTransform: 'uppercase',
    letterSpacing: -0.2,
  },
  titleHero: {
    fontSize: 34,
    lineHeight: 35,
  },
  titleRail: {
    fontSize: 25,
    lineHeight: 26,
  },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.12)',
  },
  footerText: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    letterSpacing: 1,
    color: colors.textSecondary,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.white,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  ctaText: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 0.8,
    color: colors.ink,
  },
});
