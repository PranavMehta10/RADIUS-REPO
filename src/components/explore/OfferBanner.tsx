import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, SerifText } from '@/components/ui/AppText';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { CARD_ROLE } from '@/lib/utils';
import { colors, fonts, gradients, radii, shadows, spacing } from '@/theme';

interface OfferBannerProps {
  title: string;
  detail: string;
  badge?: string;
  businessId?: string;
  onPress?: () => void;
}

/**
 * Wide promotional banner used for the special-offers strip.
 *
 * The content is demonstration data and is labelled as such on the banner.
 */
export function OfferBanner({
  title,
  detail,
  badge = 'DEMO OFFER',
  businessId,
  onPress,
}: OfferBannerProps) {
  const handlePress = () => {
    if (onPress) {
      onPress();
      return;
    }
    if (businessId) {
      router.push({ pathname: '/business/[id]', params: { id: businessId } });
    }
  };

  return (
    <Pressable
      accessibilityRole={CARD_ROLE}
      accessibilityLabel={`${badge}: ${title}`}
      onPress={handlePress}
      style={({ pressed }) => [styles.banner, pressed && styles.pressed]}>
      <LinearGradient
        colors={gradients.primary}
        start={{ x: 0, y: 0.2 }}
        end={{ x: 1, y: 0.9 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.glowOne} />
      <View style={styles.glowTwo} />

      <View style={styles.content}>
        <View style={styles.badge}>
          <Ionicons name="pricetag" size={10} color={colors.ink} />
          <AppText style={styles.badgeText}>{badge}</AppText>
        </View>
        <SerifText size={24} lineHeight={27} style={styles.title} numberOfLines={2}>
          {title}
        </SerifText>
        <AppText style={styles.detail} numberOfLines={2}>
          {detail}
        </AppText>
      </View>

      <ScalePressable
        accessibilityRole="button"
        accessibilityLabel="View offer"
        onPress={handlePress}
        scaleTo={0.94}
        style={styles.action}>
        <AppText style={styles.actionText}>View offer</AppText>
        <Ionicons name="arrow-forward" size={14} color={colors.ink} />
      </ScalePressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: spacing.lg,
    minHeight: 146,
    borderRadius: radii.xl,
    overflow: 'hidden',
    padding: 16,
    justifyContent: 'center',
    ...shadows.accent,
  },
  pressed: {
    opacity: 0.95,
  },
  glowOne: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    right: -56,
    top: -70,
    backgroundColor: 'rgba(255,184,74,0.16)',
  },
  glowTwo: {
    position: 'absolute',
    width: 130,
    height: 130,
    borderRadius: 65,
    right: 34,
    bottom: -72,
    backgroundColor: 'rgba(165,0,36,0.28)',
  },
  content: {
    maxWidth: '78%',
    gap: 5,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.accentAmber,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  badgeText: {
    fontFamily: fonts.extrabold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.ink,
  },
  title: {
    color: colors.white,
  },
  detail: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
    color: 'rgba(255,255,255,0.86)',
  },
  action: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    borderRadius: radii.pill,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
  },
  actionText: {
    fontFamily: fonts.bold,
    fontSize: 11.5,
    color: colors.ink,
  },
});
