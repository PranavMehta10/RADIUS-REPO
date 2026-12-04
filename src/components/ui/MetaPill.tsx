import { Ionicons } from '@expo/vector-icons';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { colors, fonts, radii } from '@/theme';

interface MetaPillProps {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Solid pills sit on photography; quiet pills sit on the black canvas. */
  variant?: 'glass' | 'solid' | 'quiet';
  /** Accent tone for the small brand moments (featured, live availability). */
  tone?: 'neutral' | 'accent' | 'amber';
  style?: StyleProp<ViewStyle>;
}

/**
 * The small floating metadata pill used over posters and in headers.
 * One component so every capsule in the app shares radius, height and type.
 */
export function MetaPill({
  label,
  icon,
  variant = 'glass',
  tone = 'neutral',
  style,
}: MetaPillProps) {
  const accent = tone === 'accent' || tone === 'amber';
  const iconColor =
    variant === 'solid'
      ? colors.ink
      : tone === 'amber'
        ? colors.amber
        : tone === 'accent'
          ? colors.accentHot
          : colors.text;

  return (
    <View
      style={[
        styles.pill,
        variant === 'glass' && styles.glass,
        variant === 'solid' && (accent ? styles.solidAccent : styles.solid),
        variant === 'quiet' && styles.quiet,
        style,
      ]}>
      {icon ? <Ionicons name={icon} size={10} color={iconColor} /> : null}
      <AppText
        numberOfLines={1}
        style={[
          styles.label,
          variant === 'solid' ? styles.labelOnSolid : null,
          accent && variant !== 'solid' ? { color: colors.accentHot } : null,
        ]}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '100%',
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  glass: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    backgroundColor: 'rgba(8, 8, 8, 0.52)',
  },
  solid: {
    backgroundColor: colors.white,
  },
  solidAccent: {
    backgroundColor: colors.accentHot,
  },
  quiet: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  label: {
    flexShrink: 1,
    fontFamily: fonts.bold,
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.text,
  },
  labelOnSolid: {
    color: colors.ink,
  },
});
