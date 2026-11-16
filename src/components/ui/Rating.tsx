import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { colors, fonts, radii } from '@/theme';
import { AppText } from './AppText';

interface RatingProps {
  value: number;
  count?: number;
  size?: number;
  compact?: boolean;
}

export function Rating({ value, count, size = 12, compact = false }: RatingProps) {
  return (
    <View style={styles.row}>
      <Ionicons name="star" size={size} color={colors.amber} />
      <AppText
        style={[
          styles.value,
          { fontSize: size - 0.5, color: compact ? colors.text : colors.text },
        ]}>
        {value.toFixed(1)}
      </AppText>
      {typeof count === 'number' ? (
        <AppText style={[styles.count, { fontSize: size - 1.5 }]}>
          ({count > 999 ? `${(count / 1000).toFixed(1)}k` : count})
        </AppText>
      ) : null}
    </View>
  );
}

export function RatingBadge({ value, size = 12 }: { value: number; size?: number }) {
  return (
    <View style={styles.badge}>
      <Ionicons name="star" size={size} color={colors.white} />
      <AppText style={[styles.badgeText, { fontSize: size - 0.5 }]}>{value.toFixed(1)}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  value: {
    fontFamily: fonts.bold,
    color: colors.text,
  },
  count: {
    fontFamily: fonts.regular,
    color: colors.textMuted,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  badgeText: {
    fontFamily: fonts.extrabold,
    color: colors.white,
  },
});
