import { Image } from 'expo-image';
import { StyleProp, StyleSheet, ImageStyle } from 'react-native';

import { colors } from '@/theme';

/**
 * The official RADIUS wordmark.
 *
 * The artwork is the master artwork supplied with the brand: glossy liquid
 * typography in ruby, crimson and molten orange. It is used unaltered — the
 * aspect ratio is preserved and the flat black field has been made transparent
 * so it sits directly on the app's black background with no visible box.
 */
const LOGO_SOURCE = require('../../../assets/brand/radius-logo.png');

/** Width / height of the artwork as supplied (1600 x 701). */
export const LOGO_ASPECT = 1600 / 701;

interface LogoProps {
  width?: number;
  height?: number;
  style?: StyleProp<ImageStyle>;
  priority?: 'low' | 'normal' | 'high';
  accessibilityLabel?: string;
}

export function Logo({
  width = 120,
  height,
  style,
  priority = 'high',
  accessibilityLabel = 'RADIUS',
}: LogoProps) {
  return (
    <Image
      source={LOGO_SOURCE}
      style={[
        styles.logo,
        { width, height: height ?? Math.round(width / LOGO_ASPECT) },
        style,
      ]}
      contentFit="contain"
      transition={220}
      cachePolicy="memory-disk"
      priority={priority}
      accessibilityLabel={accessibilityLabel}
      accessible
    />
  );
}

const styles = StyleSheet.create({
  logo: {
    backgroundColor: 'transparent',
    // Keeps the wordmark readable if it ever sits on a light surface.
    shadowColor: colors.black,
  },
});
