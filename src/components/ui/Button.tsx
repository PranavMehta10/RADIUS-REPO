import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { ComponentProps } from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { colors, fonts, gradients, radii, shadows } from '@/theme';
import { AppText } from './AppText';
import { ScalePressable } from './ScalePressable';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

interface ButtonProps {
  label: string;
  onPress?: () => void;
  icon?: IoniconName;
  iconPosition?: 'left' | 'right';
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'sm';
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function Button({
  label,
  onPress,
  icon,
  iconPosition = 'right',
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  disabled = false,
  loading = false,
  style,
  accessibilityLabel,
}: ButtonProps) {
  const isPrimary = variant === 'primary';
  const isDanger = variant === 'danger';
  const contentColor = isPrimary
    ? colors.white
    : isDanger
      ? colors.danger
      : colors.text;

  const body = isPrimary ? (
    <LinearGradient
      colors={gradients.primary}
      start={{ x: 0, y: 0.4 }}
      end={{ x: 1, y: 0.7 }}
      style={[styles.base, size === 'sm' ? styles.small : styles.medium, fullWidth && styles.fullWidth]}>
      {renderContent()}
    </LinearGradient>
  ) : (
    <View
      style={[
        styles.base,
        size === 'sm' ? styles.small : styles.medium,
        variant === 'secondary' && styles.secondary,
        variant === 'ghost' && styles.ghost,
        isDanger && styles.danger,
        fullWidth && styles.fullWidth,
      ]}>
      {renderContent()}
    </View>
  );

  function renderContent() {
    if (loading) {
      return <ActivityIndicator size="small" color={contentColor} />;
    }
    return (
      <View style={styles.content}>
        {icon && iconPosition === 'left' ? (
          <Ionicons name={icon} size={size === 'sm' ? 15 : 17} color={contentColor} />
        ) : null}
        <AppText
          style={[
            styles.label,
            { color: contentColor },
            size === 'sm' && styles.labelSmall,
          ]}>
          {label}
        </AppText>
        {icon && iconPosition === 'right' ? (
          <Ionicons name={icon} size={size === 'sm' ? 15 : 17} color={contentColor} />
        ) : null}
      </View>
    );
  }

  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled || loading}
      onPress={onPress}
      style={[
        isPrimary && shadows.accent,
        disabled && styles.disabled,
        style,
      ]}>
      {body}
    </ScalePressable>
  );
}

interface IconButtonProps {
  icon: IoniconName;
  onPress?: () => void;
  size?: number;
  iconSize?: number;
  variant?: 'glass' | 'dark' | 'accent' | 'plain' | 'danger';
  color?: string;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
  filled?: boolean;
}

export function IconButton({
  icon,
  onPress,
  size = 42,
  iconSize = 20,
  variant = 'glass',
  color,
  accessibilityLabel,
  style,
  filled = false,
}: IconButtonProps) {
  const isAccent = variant === 'accent';
  const isDanger = variant === 'danger';
  const tint = color ?? (isAccent ? colors.white : isDanger ? colors.danger : colors.text);

  const frame = [styles.iconButton, { width: size, height: size, borderRadius: size / 2 }];

  const body = isAccent ? (
    <LinearGradient
      colors={gradients.accent}
      start={{ x: 0, y: 0.3 }}
      end={{ x: 1, y: 0.8 }}
      style={[frame, styles.accentFill]}>
      <Ionicons name={filled ? `${icon}` : icon} size={iconSize} color={tint} />
    </LinearGradient>
  ) : (
    <View
      style={[
        frame,
        variant === 'glass' && styles.iconGlass,
        variant === 'dark' && styles.iconDark,
        isDanger && styles.iconDanger,
        variant === 'plain' && styles.iconPlain,
      ]}>
      <Ionicons name={filled ? `${icon}` : icon} size={iconSize} color={tint} />
    </View>
  );

  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={6}
      style={[isAccent && shadows.accent, style]}>
      {body}
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  medium: {
    height: 52,
    paddingHorizontal: 24,
  },
  small: {
    height: 40,
    paddingHorizontal: 16,
  },
  fullWidth: {
    width: '100%',
  },
  secondary: {
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  ghost: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.border,
  },
  danger: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(255, 107, 107, 0.24)',
  },
  disabled: {
    opacity: 0.42,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: -0.1,
  },
  labelSmall: {
    fontSize: 12,
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  accentFill: {
    borderWidth: 0,
  },
  iconGlass: {
    backgroundColor: 'rgba(15, 12, 12, 0.52)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  iconDark: {
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  iconDanger: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(255,107,107,0.25)',
  },
  iconPlain: {
    backgroundColor: 'transparent',
  },
});
