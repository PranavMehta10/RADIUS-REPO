import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/ui/Button';
import { AppText, SerifText } from '@/components/ui/AppText';
import { useApp } from '@/lib/AppContext';
import { costValueLabel } from '@/lib/businessModel';
import { CARD_ROLE, distanceKm, formatDistance } from '@/lib/utils';
import { colors, fonts, radii, shadows, spacing } from '@/theme';
import type { Business } from '@/types';

interface PopularCardProps {
  business: Business;
  width?: number;
  height?: number;
  /** Compact tiles drop the offer badge and cost line. */
  compact?: boolean;
}

/**
 * Image-led discovery card used across Explore.
 *
 * Everything sits directly on the photograph, so the card is built from a
 * bottom scrim plus a soft top wash rather than a solid panel.
 */
export function PopularCard({
  business,
  width = 244,
  height = 320,
  compact = false,
}: PopularCardProps) {
  const { location, isBusinessSaved, toggleSavedBusiness, haptic } = useApp();
  const saved = isBusinessSaved(business.id);
  const distance = formatDistance(distanceKm(business, location));
  const offer = business.offers[0];

  const open = () =>
    router.push({ pathname: '/business/[id]', params: { id: business.id } });

  const toggleSave = () => {
    toggleSavedBusiness(business.id);
    haptic();
  };

  return (
    <Pressable
      accessibilityRole={CARD_ROLE}
      accessibilityLabel={`${business.name}, ${business.categoryLabel}`}
      onPress={open}
      style={({ pressed }) => [
        styles.card,
        { width, height },
        pressed && styles.pressed,
      ]}>
      <Image
        source={business.cover}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={320}
      />
      <LinearGradient
        colors={['rgba(8,8,8,0.32)', 'rgba(8,8,8,0.02)', 'rgba(8,8,8,0.1)', 'rgba(8,8,8,0.34)']}
        locations={[0, 0.42, 0.66, 1]}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(6,4,5,0)', 'rgba(6,4,5,0.8)', 'rgba(5,3,4,0.97)']}
        locations={[0, 0.46, 1]}
        style={styles.textScrim}
      />

      <View style={styles.topRow}>
        <View style={styles.badge}>
          <View style={styles.badgeDot} />
          <AppText style={styles.badgeText}>{business.categoryLabel.toUpperCase()}</AppText>
        </View>
        <IconButton
          icon={saved ? 'bookmark' : 'bookmark-outline'}
          size={34}
          iconSize={15}
          variant="glass"
          color={saved ? colors.accentHot : colors.text}
          accessibilityLabel={saved ? 'Remove from saved' : 'Save place'}
          onPress={toggleSave}
        />
      </View>

      <View style={styles.bottom}>
        {offer && !compact ? (
          <View style={styles.offerPill}>
            <Ionicons name="pricetag" size={10} color={colors.ink} />
            <AppText style={styles.offerText} numberOfLines={1}>
              {offer.title}
            </AppText>
          </View>
        ) : null}
        <AppText style={styles.meta} numberOfLines={1}>
          {business.neighborhood} · {distance}
        </AppText>
        <SerifText size={compact ? 19 : 23} lineHeight={compact ? 22 : 26} style={styles.name}>
          {business.name}
        </SerifText>
        <AppText style={styles.cuisine} numberOfLines={1}>
          {business.cuisine}
        </AppText>

        <View style={styles.footer}>
          <View style={styles.ratingRow}>
            <Ionicons name="star" size={12} color={colors.amber} />
            <AppText style={styles.rating}>{business.rating.toFixed(1)}</AppText>
            <AppText style={styles.reviews}>({business.reviewCount})</AppText>
          </View>
          {!compact ? (
            <View style={styles.costRow}>
              <AppText style={styles.cost}>{costValueLabel(business)}</AppText>
              {business.costForTwoKnown === false ? null : (
                <AppText style={styles.costFor}>for two</AppText>
              )}
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  pressed: {
    opacity: 0.94,
    transform: [{ scale: 0.99 }],
  },
  textScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '60%',
  },
  topRow: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    backgroundColor: 'rgba(8,8,8,0.58)',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  badgeDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accentHot,
  },
  badgeText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.text,
  },
  offerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    maxWidth: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.accentHot,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  offerText: {
    flexShrink: 1,
    fontFamily: fonts.bold,
    fontSize: 8,
    color: colors.ink,
  },
  bottom: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 13,
    gap: 3,
  },
  meta: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    letterSpacing: 0.2,
    color: colors.textSecondary,
  },
  name: {
    color: colors.white,
  },
  cuisine: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rating: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  reviews: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  costRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  cost: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  costFor: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.textMuted,
  },
});

export const popularCardSpacing = spacing.lg;
