import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { colors, fonts, radii } from '@/theme';

export interface PillNavItem<T extends string> {
  id: T;
  label: string;
}

interface PillNavProps<T extends string> {
  items: PillNavItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** Horizontal padding so the first and last pill breathe at the screen edge. */
  contentPadding?: number;
}

/**
 * The minimal top pill navigation from the Explore reference: quiet capsules at
 * rest, one solid white capsule for the active destination.
 */
export function PillNav<T extends string>({
  items,
  value,
  onChange,
  contentPadding = 20,
}: PillNavProps<T>) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.row, { paddingHorizontal: contentPadding }]}>
      {items.map((item) => {
        const active = item.id === value;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item.label}
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={() => onChange(item.id)}
            style={({ pressed }) => [
              styles.pill,
              active && styles.pillActive,
              pressed && styles.pressed,
            ]}>
            <AppText style={[styles.label, active && styles.labelActive]}>{item.label}</AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: 8,
    alignItems: 'center',
  },
  pill: {
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: 'rgba(16, 16, 16, 0.6)',
  },
  pillActive: {
    backgroundColor: colors.white,
    borderColor: colors.white,
  },
  pressed: {
    opacity: 0.86,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: 0.2,
    color: colors.textSecondary,
  },
  labelActive: {
    color: colors.ink,
    fontFamily: fonts.bold,
  },
});
