import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { useApp } from '@/lib/AppContext';
import { colors, fonts, radii, spacing } from '@/theme';

interface DestinationSearchBarProps {
  placeholder?: string;
}

/**
 * The Explore search field.
 *
 * The destination selector sits inside the same pill as the search entry so
 * the two read as one control. The destination is chosen independently of the
 * device location — searching for cafés in Sector 6 while standing in Sector
 * 16 is the normal case, not an edge case.
 */
export function DestinationSearchBar({
  placeholder = 'Search places, cuisines or a sector',
}: DestinationSearchBarProps) {
  const { location } = useApp();

  return (
    <View style={styles.pill}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Search destination: ${location.area}. Change destination`}
        onPress={() => router.push('/location')}
        style={({ pressed }) => [styles.destination, pressed && styles.pressed]}>
        <View style={styles.pin}>
          <Ionicons name="locate" size={13} color={colors.ink} />
        </View>
        <AppText style={styles.destinationText} numberOfLines={1}>
          {location.label}
        </AppText>
        <Ionicons name="chevron-down" size={13} color={colors.textSecondary} />
      </Pressable>

      <View style={styles.divider} />

      <Pressable
        accessibilityRole="search"
        accessibilityLabel="Search places"
        onPress={() => router.push('/search')}
        style={({ pressed }) => [styles.search, pressed && styles.pressed]}>
        <Ionicons name="search" size={17} color={colors.textSecondary} />
        <AppText style={styles.placeholder} numberOfLines={1}>
          {placeholder}
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 54,
    marginHorizontal: spacing.lg,
    paddingHorizontal: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  destination: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    maxWidth: '44%',
    paddingLeft: 4,
    paddingRight: 8,
  },
  pressed: {
    opacity: 0.7,
  },
  pin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentHot,
  },
  destinationText: {
    flexShrink: 1,
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  divider: {
    width: 1,
    height: 22,
    backgroundColor: colors.border,
    marginHorizontal: 6,
  },
  search: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingRight: 8,
  },
  placeholder: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    color: colors.textMuted,
  },
});
