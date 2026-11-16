import { Image } from 'expo-image';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { colors, fonts } from '@/theme';
import { AppText } from './AppText';
import { initials } from '@/lib/utils';
import type { AvatarCrop, ImageRef } from '@/types';

interface AvatarProps {
  source?: ImageRef;
  name: string;
  size?: number;
  ring?: boolean;
  ringColor?: string;
  /** Zoom and offset applied to an uploaded picture. */
  crop?: AvatarCrop;
  style?: StyleProp<ViewStyle>;
}

export function Avatar({
  source,
  name,
  size = 40,
  ring = false,
  ringColor = colors.accent,
  crop,
  style,
}: AvatarProps) {
  const transform = crop
    ? [
        { translateX: crop.translateX },
        { translateY: crop.translateY },
        { scale: Math.max(1, crop.scale) },
      ]
    : undefined;

  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: ring ? 1.5 : 1,
          borderColor: ring ? ringColor : colors.border,
        },
        style,
      ]}>
      {source ? (
        <Image
          source={source}
          style={[styles.image, transform ? { transform } : null]}
          contentFit="cover"
          transition={180}
        />
      ) : (
        <AppText style={[styles.initials, { fontSize: size * 0.32 }]}>{initials(name)}</AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  initials: {
    fontFamily: fonts.bold,
    color: colors.textSecondary,
  },
});
