import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText, SerifText } from '@/components/ui/AppText';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useApp } from '@/lib/AppContext';
import { CARD_ROLE, distanceKm, formatDistance } from '@/lib/utils';
import { colors, fonts, radii, shadows, spacing } from '@/theme';
import type { Business } from '@/types';

interface EditorialFeatureProps {
  business: Business;
  supporting: Business[];
}

/**
 * The editorial "featured experience" block: one large image-led card with a
 * run of smaller supporting tiles beneath it.
 */
export function EditorialFeature({ business, supporting }: EditorialFeatureProps) {
  const { location } = useApp();
  const distance = formatDistance(distanceKm(business, location));

  const open = (id: string) =>
    router.push({ pathname: '/business/[id]', params: { id } });

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole={CARD_ROLE}
        accessibilityLabel={`Featured: ${business.name}`}
        onPress={() => open(business.id)}
        style={({ pressed }) => [styles.hero, pressed && styles.pressed]}>
        <Image
          source={business.cover}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={320}
        />
        <LinearGradient
          colors={['rgba(8,8,8,0.30)', 'rgba(8,8,8,0.08)', 'rgba(6,4,5,0.55)', 'rgba(6,4,5,0.97)']}
          locations={[0, 0.3, 0.6, 1]}
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.heroTop}>
          <View style={styles.tag}>
            <Ionicons name="sparkles" size={10} color={colors.ink} />
            <AppText style={styles.tagText}>FEATURED EXPERIENCE</AppText>
          </View>
          <View style={styles.ratingPill}>
            <Ionicons name="star" size={11} color={colors.amber} />
            <AppText style={styles.ratingText}>{business.rating.toFixed(1)}</AppText>
          </View>
        </View>

        <View style={styles.heroBottom}>
          <AppText style={styles.heroKicker}>
            {business.categoryLabel.toUpperCase()} · {business.neighborhood.toUpperCase()}
          </AppText>
          <SerifText size={31} lineHeight={34} style={styles.heroTitle}>
            {business.name}
          </SerifText>
          <AppText style={styles.heroBody} numberOfLines={2}>
            {business.tagline}. {business.description.split('.')[0]}.
          </AppText>

          <View style={styles.heroFooter}>
            <View style={styles.heroMeta}>
              <Ionicons name="navigate-outline" size={13} color={colors.textSecondary} />
              <AppText style={styles.heroMetaText}>{distance} away</AppText>
            </View>
            {business.bookingAvailable ? (
              <ScalePressable
                accessibilityRole="button"
                accessibilityLabel={`Book a table at ${business.name}`}
                onPress={() =>
                  router.push({ pathname: '/book/[id]', params: { id: business.id } })
                }
                scaleTo={0.96}
                style={styles.heroCta}>
                <AppText style={styles.heroCtaText}>
                  {business.bookingLabel ?? 'Book a table'}
                </AppText>
                <Ionicons name="arrow-forward" size={14} color={colors.ink} />
              </ScalePressable>
            ) : null}
          </View>
        </View>
      </Pressable>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tiles}>
        {supporting.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole={CARD_ROLE}
            accessibilityLabel={item.name}
            onPress={() => open(item.id)}
            style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
            <Image
              source={item.cover}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={260}
            />
            <LinearGradient
              colors={['rgba(8,8,8,0.02)', 'rgba(6,4,5,0.92)']}
              locations={[0.35, 1]}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.tileBottom}>
              <AppText style={styles.tileName} numberOfLines={1}>
                {item.name}
              </AppText>
              <AppText style={styles.tileMeta} numberOfLines={1}>
                {item.categoryLabel} · {item.neighborhood}
              </AppText>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
  },
  hero: {
    height: 330,
    marginHorizontal: spacing.lg,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  pressed: {
    opacity: 0.94,
  },
  heroTop: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.accentHot,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  tagText: {
    fontFamily: fonts.extrabold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.ink,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    backgroundColor: 'rgba(8,8,8,0.6)',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  ratingText: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    color: colors.text,
  },
  heroBottom: {
    position: 'absolute',
    left: 18,
    right: 18,
    bottom: 17,
    gap: 4,
  },
  heroKicker: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.3,
    color: colors.accentHot,
  },
  heroTitle: {
    color: colors.white,
  },
  heroBody: {
    marginTop: 2,
    maxWidth: 340,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  heroFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.14)',
  },
  heroMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  heroMetaText: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  heroCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 40,
    borderRadius: radii.pill,
    backgroundColor: colors.accentHot,
    paddingHorizontal: 16,
  },
  heroCtaText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.ink,
  },
  tiles: {
    gap: 10,
    paddingHorizontal: spacing.lg,
  },
  tile: {
    width: 132,
    height: 116,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tileBottom: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 9,
    gap: 1,
  },
  tileName: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  tileMeta: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textSecondary,
  },
});
