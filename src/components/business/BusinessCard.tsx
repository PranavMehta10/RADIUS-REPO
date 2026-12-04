import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, View, ViewStyle } from 'react-native';

import { useApp } from '@/lib/AppContext';
import { costForTwoLabel } from '@/lib/businessModel';
import { distanceKm, formatDistance } from '@/lib/utils';
import { colors, fonts, radii, shadows, spacing } from '@/theme';
import type { Business } from '@/types';
import { useToast } from '../ui/Toast';
import { AppText, SerifText } from '../ui/AppText';
import { IconButton } from '../ui/Button';
import { Rating, RatingBadge } from '../ui/Rating';

interface BusinessCardProps {
  business: Business;
  variant?: 'feature' | 'poster' | 'compact' | 'wide';
  width?: number;
  style?: ViewStyle;
  onPress?: () => void;
}

// A card that contains its own buttons must not be a <button> on web, where
// nested interactive elements are invalid HTML. Native keeps the button role.
const CARD_ROLE = Platform.OS === 'web' ? undefined : 'button';

export function BusinessCard({
  business,
  variant = 'poster',
  width,
  style,
  onPress,
}: BusinessCardProps) {
  const { location, isBusinessSaved, toggleSavedBusiness, haptic } = useApp();
  const { showToast } = useToast();
  const saved = isBusinessSaved(business.id);
  const distance = formatDistance(distanceKm(business, location));
  const offer = business.offers[0];

  const openBusiness = () => {
    if (onPress) onPress();
    else router.push({ pathname: '/business/[id]', params: { id: business.id } });
  };

  const toggleSave = () => {
    toggleSavedBusiness(business.id);
    haptic();
    showToast(saved ? 'Removed from saved places' : 'Saved to your places');
  };

  const book = () => {
    haptic('medium');
    router.push({ pathname: '/book/[id]', params: { id: business.id } });
  };

  if (variant === 'feature') {
    return (
      <Pressable
        accessibilityRole={CARD_ROLE}
        accessibilityLabel={`${business.name}, ${business.cuisine}`}
        onPress={openBusiness}
        style={({ pressed }) => [styles.feature, pressed && styles.pressed, style]}>
        <Image
          source={business.cover}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={350}
        />
        <LinearGradient
          colors={['rgba(8,8,8,0.02)', 'rgba(8,8,8,0.12)', 'rgba(6,4,5,0.94)']}
          locations={[0.1, 0.42, 0.86]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.featureTop}>
          <View style={styles.pickPill}>
            <View style={styles.pickDot} />
            <AppText style={styles.pickText}>TONIGHT’S PICK</AppText>
          </View>
          <IconButton
            icon={saved ? 'bookmark' : 'bookmark-outline'}
            onPress={toggleSave}
            accessibilityLabel={saved ? 'Remove from saved' : 'Save place'}
            size={40}
            iconSize={18}
            color={saved ? colors.accent : colors.text}
          />
        </View>
        <View style={styles.featureContent}>
          <View style={styles.featureMetaTop}>
            <View style={styles.openRow}>
              <View style={[styles.openDot, !business.openNow && styles.closedDot]} />
              <AppText style={styles.openText}>
                {business.openNow ? `Open until ${business.hours.close}` : 'Opens later'}
              </AppText>
            </View>
            <AppText style={styles.featureMetaDivider}>·</AppText>
            <AppText style={styles.openText}>{business.neighborhood}, {business.city}</AppText>
          </View>
          <SerifText size={38} style={styles.featureTitle}>
            {business.name}
          </SerifText>
          <View style={styles.featureMeta}>
            <Rating value={business.rating} count={business.reviewCount} size={12} />
            <View style={styles.metaDot} />
            <AppText style={styles.metaText}>{business.cuisine}</AppText>
            <View style={styles.metaDot} />
            <AppText style={styles.metaText}>{costForTwoLabel(business)}</AppText>
          </View>
          {offer ? (
            <View style={styles.offerPill}>
              <Ionicons name="pricetag" size={12} color={colors.accent} />
              <AppText style={styles.offerText} numberOfLines={1}>
                {offer.title}
              </AppText>
            </View>
          ) : null}
          <View style={styles.featureFooter}>
            <View style={styles.distanceRow}>
              <Ionicons name="navigate" size={13} color={colors.textMuted} />
              <AppText style={styles.distanceText}>{distance} away</AppText>
            </View>
            {business.bookingAvailable ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Book a table at ${business.name}`}
                onPress={book}
                style={({ pressed }) => [styles.bookButton, pressed && { opacity: 0.9 }]}>
                <AppText style={styles.bookButtonText}>
                  {business.bookingLabel ?? 'Book a table'}
                </AppText>
                <Ionicons name="arrow-forward" size={15} color={colors.white} />
              </Pressable>
            ) : (
              <View style={styles.viewButton}>
                <AppText style={styles.viewButtonText}>View place</AppText>
                <Ionicons name="arrow-forward" size={14} color={colors.text} />
              </View>
            )}
          </View>
        </View>
      </Pressable>
    );
  }

  if (variant === 'compact') {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={openBusiness}
        style={({ pressed }) => [styles.compact, pressed && styles.pressedSoft, style]}>
        <Image
          source={business.cover}
          style={styles.compactImage}
          contentFit="cover"
          transition={250}
        />
        <View style={styles.compactBody}>
          <View style={styles.compactTitleRow}>
            <AppText variant="title" numberOfLines={2} style={styles.compactName}>
              {business.name}
            </AppText>
            <Rating value={business.rating} size={11} />
          </View>
          <AppText style={styles.compactCategory} numberOfLines={1}>
            {business.cuisine}
          </AppText>
          <View style={styles.compactMeta}>
            <AppText style={styles.compactMetaText}>{business.neighborhood}</AppText>
            <View style={styles.metaDot} />
            <AppText style={styles.compactMetaText}>{distance}</AppText>
            <View style={styles.metaDot} />
            <AppText style={styles.compactMetaText}>{costForTwoLabel(business)}</AppText>
          </View>
          {offer ? (
            <View style={styles.compactOffer}>
              <Ionicons name="pricetag-outline" size={11} color={colors.accent} />
              <AppText style={styles.compactOfferText} numberOfLines={1}>
                {offer.title}
              </AppText>
            </View>
          ) : null}
        </View>
        <Ionicons name="chevron-forward" size={15} color={colors.textMuted} />
      </Pressable>
    );
  }

  if (variant === 'wide') {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={openBusiness}
        style={({ pressed }) => [
          styles.wide,
          width ? { width } : null,
          pressed && styles.pressed,
          style,
        ]}>
        <Image source={business.cover} style={styles.wideImage} contentFit="cover" transition={300} />
        <LinearGradient
          colors={['rgba(8,8,8,0)', 'rgba(8,8,8,0.74)']}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.wideTop}>
          <RatingBadge value={business.rating} />
          {offer ? (
            <View style={styles.wideOffer}>
              <AppText style={styles.wideOfferText}>OFFER</AppText>
            </View>
          ) : null}
        </View>
        <View style={styles.wideBottom}>
          <AppText style={styles.wideKicker}>{business.categoryLabel.toUpperCase()}</AppText>
          <SerifText size={27} style={styles.wideTitle}>
            {business.name}
          </SerifText>
          <View style={styles.wideMeta}>
            <AppText style={styles.wideMetaText}>{business.neighborhood}</AppText>
            <View style={styles.metaDot} />
            <AppText style={styles.wideMetaText}>{distance}</AppText>
          </View>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole={CARD_ROLE}
      onPress={openBusiness}
      style={({ pressed }) => [
        styles.poster,
        width ? { width } : null,
        pressed && styles.pressed,
        style,
      ]}>
      <Image
        source={business.cover}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={300}
      />
      <LinearGradient
        colors={['rgba(8,8,8,0.12)', 'rgba(8,8,8,0.02)', 'rgba(6,4,5,0.94)']}
        locations={[0, 0.4, 0.88]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.posterTop}>
        <RatingBadge value={business.rating} />
        <IconButton
          icon={saved ? 'bookmark' : 'bookmark-outline'}
          onPress={toggleSave}
          accessibilityLabel={saved ? 'Remove from saved' : 'Save place'}
          size={34}
          iconSize={16}
          color={saved ? colors.accent : colors.text}
        />
      </View>
      <View style={styles.posterContent}>
        {offer ? (
          <View style={styles.posterOffer}>
            <View style={styles.offerDot} />
            <AppText style={styles.posterOfferText} numberOfLines={1}>
              {offer.badge ?? 'OFFER'} · {offer.title}
            </AppText>
          </View>
        ) : null}
        <AppText style={styles.posterCategory}>{business.categoryLabel.toUpperCase()}</AppText>
        <AppText variant="h3" style={styles.posterTitle} numberOfLines={2}>
          {business.name}
        </AppText>
        <View style={styles.posterMeta}>
          <AppText style={styles.posterMetaText}>{business.cuisine}</AppText>
          <View style={styles.metaDot} />
          <AppText style={styles.posterMetaText}>{distance}</AppText>
        </View>
        <View style={styles.posterFooter}>
          <AppText style={styles.posterCost}>{costForTwoLabel(business)}</AppText>
          <View style={styles.arrowCircle}>
            <Ionicons name="arrow-forward" size={13} color={colors.white} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.92,
    transform: [{ scale: 0.992 }],
  },
  pressedSoft: {
    opacity: 0.82,
  },
  feature: {
    height: 410,
    borderRadius: radii.xl + 2,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    ...shadows.card,
  },
  featureTop: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pickPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(9, 10, 11, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pickDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.accent,
  },
  pickText: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.3,
    color: colors.text,
  },
  featureContent: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 19,
  },
  featureMetaTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  openRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  openDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.accent,
  },
  closedDot: {
    backgroundColor: colors.textMuted,
  },
  openText: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  featureMetaDivider: {
    fontSize: 10,
    color: colors.textMuted,
  },
  featureTitle: {
    color: colors.white,
    marginBottom: 7,
  },
  featureMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  metaText: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: colors.textMuted,
  },
  offerPill: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(208, 0, 50, 0.11)',
    borderWidth: 1,
    borderColor: 'rgba(208, 0, 50, 0.22)',
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: '100%',
  },
  offerText: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.accent,
    flexShrink: 1,
  },
  featureFooter: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  distanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  distanceText: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.textMuted,
  },
  bookButton: {
    height: 42,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 17,
  },
  bookButtonText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.white,
  },
  viewButton: {
    height: 42,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(13, 9, 9, 0.52)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 17,
  },
  viewButtonText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  poster: {
    width: 252,
    height: 326,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  posterTop: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  posterContent: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 15,
  },
  posterOffer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 7,
  },
  offerDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.accent,
  },
  posterOfferText: {
    flex: 1,
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 0.7,
    color: colors.accent,
    textTransform: 'uppercase',
  },
  posterCategory: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.4,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  posterTitle: {
    fontSize: 19,
    lineHeight: 24,
    color: colors.white,
  },
  posterMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 5,
  },
  posterMetaText: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  posterFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  posterCost: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.text,
  },
  arrowCircle: {
    width: 27,
    height: 27,
    borderRadius: 13.5,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    padding: 11,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  compactImage: {
    width: 88,
    height: 104,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceRaised,
  },
  compactBody: {
    flex: 1,
    gap: 3,
  },
  compactTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  compactName: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 16.5,
  },
  compactCategory: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  compactMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 2,
  },
  compactMetaText: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  compactOffer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  compactOfferText: {
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    color: colors.accent,
    flexShrink: 1,
  },
  wide: {
    width: 280,
    height: 340,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  wideImage: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
  },
  wideTop: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  wideOffer: {
    backgroundColor: colors.accent,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  wideOfferText: {
    fontFamily: fonts.extrabold,
    fontSize: 8,
    letterSpacing: 0.8,
    color: colors.white,
  },
  wideBottom: {
    position: 'absolute',
    left: 18,
    right: 18,
    bottom: 18,
  },
  wideKicker: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.4,
    color: colors.accent,
    marginBottom: 3,
  },
  wideTitle: {
    color: colors.white,
  },
  wideMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 5,
  },
  wideMetaText: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
});
