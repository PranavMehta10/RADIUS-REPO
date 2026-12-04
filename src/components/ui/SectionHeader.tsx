import { Ionicons } from '@expo/vector-icons';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { colors, fonts, spacing } from '@/theme';
import { AppText, SerifText } from './AppText';
import { ScalePressable } from './ScalePressable';

interface SectionHeaderProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
  serif?: boolean;
  /** Compact rail header: small title on the left, action on the right. */
  compact?: boolean;
}

export function SectionHeader({
  eyebrow,
  title,
  subtitle,
  actionLabel = 'See all',
  onAction,
  style,
  serif = false,
  compact = false,
}: SectionHeaderProps) {
  return (
    <View style={[styles.row, compact && styles.compactRow, style]}>
      <View style={styles.copy}>
        {eyebrow && !compact ? (
          <View style={styles.eyebrowRow}>
            <View style={styles.line} />
            <AppText variant="label" style={styles.eyebrow}>
              {eyebrow}
            </AppText>
          </View>
        ) : null}
        {serif ? (
          <SerifText size={30} style={styles.title}>
            {title}
          </SerifText>
        ) : compact ? (
          <AppText style={styles.compactTitle}>{title}</AppText>
        ) : (
          <AppText variant="h2" style={styles.sansTitle}>
            {title}
          </AppText>
        )}
        {subtitle ? (
          <AppText variant="small" style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {onAction ? (
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel}: ${title}`}
          onPress={onAction}
          style={styles.action}
          scaleTo={0.95}>
          <AppText variant="small" style={[styles.actionText, compact && styles.actionTextCompact]}>
            {actionLabel}
          </AppText>
          {!compact ? (
            <Ionicons name="arrow-forward" size={13} color={colors.textSecondary} />
          ) : null}
        </ScalePressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  copy: {
    flex: 1,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  line: {
    width: 14,
    height: 1,
    backgroundColor: colors.accent,
  },
  eyebrow: {
    color: colors.textSecondary,
    fontSize: 9.5,
  },
  title: {
    color: colors.text,
  },
  sansTitle: {
    fontSize: 22,
    lineHeight: 28,
  },
  subtitle: {
    marginTop: 5,
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: 12,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingBottom: 5,
  },
  actionText: {
    fontFamily: 'Manrope_600SemiBold',
    color: colors.textSecondary,
  },
  compactRow: {
    alignItems: 'center',
  },
  compactTitle: {
    fontFamily: fonts.display,
    fontSize: 19,
    lineHeight: 23,
    letterSpacing: 0.1,
    textTransform: 'uppercase',
    color: colors.text,
  },
  actionTextCompact: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1,
    color: colors.textSecondary,
  },
});
