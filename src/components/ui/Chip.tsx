import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { ComponentProps } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { colors, fonts, gradients, radii } from '@/theme';
import { AppText } from './AppText';
import { ScalePressable } from './ScalePressable';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

interface ChipProps {
  label: string;
  active?: boolean;
  icon?: IoniconName;
  onPress?: () => void;
  variant?: 'outline' | 'soft' | 'dark' | 'accent';
  size?: 'md' | 'sm';
  style?: StyleProp<ViewStyle>;
  count?: number;
}

export function Chip({
  label,
  active = false,
  icon,
  onPress,
  variant = 'outline',
  size = 'md',
  style,
  count,
}: ChipProps) {
  const isAccent = active || variant === 'accent';
  // Selected filters follow the reference: a solid white capsule on black.
  // The gradient is reserved for explicitly branded accent chips.
  const textColor = active
    ? colors.ink
    : variant === 'accent'
      ? colors.white
      : colors.textSecondary;

  const content = (
    <View style={styles.content}>
      {icon ? (
        <Ionicons name={icon} size={size === 'sm' ? 13 : 15} color={textColor} />
      ) : null}
      <AppText
        style={[
          styles.label,
          { color: textColor },
          size === 'sm' && styles.labelSmall,
          active && styles.labelActive,
        ]}>
        {label}
      </AppText>
      {typeof count === 'number' ? (
        <View style={[styles.count, active && styles.countOnWhite, variant === 'accent' && styles.countActive]}>
          <AppText
            style={[
              styles.countText,
              { color: active ? colors.ink : variant === 'accent' ? colors.white : colors.textMuted },
            ]}>
            {count}
          </AppText>
        </View>
      ) : null}
    </View>
  );

  if (isAccent) {
    const fill =
      active && variant !== 'accent' ? (
        <View
          style={[
            styles.base,
            size === 'sm' ? styles.small : styles.medium,
            styles.activeFill,
            style,
          ]}>
          {content}
        </View>
      ) : (
        <LinearGradient
          colors={gradients.primary}
          start={{ x: 0, y: 0.35 }}
          end={{ x: 1, y: 0.75 }}
          style={[
            styles.base,
            size === 'sm' ? styles.small : styles.medium,
            styles.accentFill,
            style,
          ]}>
          {content}
        </LinearGradient>
      );

    if (!onPress) {
      return fill;
    }

    return (
      <ScalePressable
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={onPress}
        scaleTo={0.96}
        style={styles.accentPress}>
        {fill}
      </ScalePressable>
    );
  }

  const resolved: 'outline' | 'soft' | 'dark' = isAccent ? 'outline' : variant;

  if (!onPress) {
    return (
      <View
        style={[
          styles.base,
          size === 'sm' && styles.small,
          styles[resolved],
          style,
        ]}>
        {content}
      </View>
    );
  }

  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      scaleTo={0.96}
      style={[
        styles.base,
        size === 'sm' && styles.small,
        styles[resolved],
        style,
      ]}>
      {content}
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  base: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    overflow: 'hidden',
  },
  small: {
    height: 32,
    paddingHorizontal: 12,
  },
  medium: {
    height: 38,
    paddingHorizontal: 16,
  },
  outline: {
    backgroundColor: 'rgba(23, 19, 19, 0.72)',
    borderColor: colors.border,
  },
  soft: {
    backgroundColor: colors.surfaceRaised,
    borderColor: 'transparent',
  },
  dark: {
    backgroundColor: 'rgba(8, 8, 8, 0.66)',
    borderColor: colors.border,
  },
  accentPress: {
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  accentFill: {
    borderColor: 'transparent',
  },
  activeFill: {
    backgroundColor: colors.white,
    borderColor: colors.white,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.textSecondary,
    letterSpacing: -0.1,
  },
  labelSmall: {
    fontSize: 11,
  },
  labelActive: {
    fontFamily: fonts.bold,
    color: colors.ink,
  },
  count: {
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countActive: {
    backgroundColor: 'rgba(0, 0, 0, 0.18)',
  },
  countOnWhite: {
    backgroundColor: 'rgba(0, 0, 0, 0.07)',
  },
  countText: {
    fontFamily: fonts.bold,
    fontSize: 9,
  },
});
