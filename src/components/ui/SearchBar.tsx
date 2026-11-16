import { Ionicons } from '@expo/vector-icons';
import { ComponentProps } from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';

import { colors, fonts, radii, spacing } from '@/theme';
import { AppText } from './AppText';
import { ScalePressable } from './ScalePressable';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

interface SearchBarProps {
  value?: string;
  placeholder?: string;
  onChangeText?: (value: string) => void;
  onPress?: () => void;
  onFilter?: () => void;
  filterCount?: number;
  autoFocus?: boolean;
  style?: StyleProp<ViewStyle>;
  icon?: IoniconName;
  rightLabel?: string;
  onRightPress?: () => void;
  onSubmitEditing?: () => void;
  returnKeyType?: 'search' | 'done' | 'go';
  editable?: boolean;
}

export function SearchBar({
  value,
  placeholder = 'Search restaurants, cafés, places',
  onChangeText,
  onPress,
  onFilter,
  filterCount = 0,
  autoFocus = false,
  style,
  icon = 'search',
  rightLabel,
  onRightPress,
  onSubmitEditing,
  returnKeyType = 'search',
  editable = true,
}: SearchBarProps) {
  const interactive = Boolean(onPress);

  const content = (
    <View style={[styles.container, interactive && styles.interactive, style]}>
      <Ionicons name={icon} size={18} color={colors.textMuted} />
      {interactive ? (
        <AppText style={styles.placeholderText} numberOfLines={1}>
          {value || placeholder}
        </AppText>
      ) : (
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          style={styles.input}
          autoFocus={autoFocus}
          editable={editable}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
        />
      )}
      {rightLabel && onRightPress ? (
        <ScalePressable onPress={onRightPress} style={styles.rightLabel} scaleTo={0.95}>
          <AppText style={styles.rightLabelText}>{rightLabel}</AppText>
        </ScalePressable>
      ) : null}
      {onFilter ? (
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel="Open filters"
          onPress={onFilter}
          style={[styles.filter, filterCount > 0 && styles.filterActive]}
          scaleTo={0.94}>
          <Ionicons
            name="options-outline"
            size={18}
            color={filterCount > 0 ? colors.white : colors.text}
          />
          {filterCount > 0 ? (
            <View style={styles.filterBadge}>
              <AppText style={styles.filterCount}>{filterCount}</AppText>
            </View>
          ) : null}
        </ScalePressable>
      ) : null}
    </View>
  );

  if (interactive) {
    return (
      <Pressable accessibilityRole="search" onPress={onPress}>
        {content}
      </Pressable>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  container: {
    minHeight: 54,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: spacing.md,
    paddingRight: 7,
    gap: 10,
  },
  interactive: {
    minHeight: 52,
  },
  input: {
    flex: 1,
    height: 52,
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 13,
    paddingVertical: 0,
  },
  placeholderText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.textMuted,
  },
  filter: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  filterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 15,
    height: 15,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterCount: {
    fontFamily: fonts.bold,
    fontSize: 8,
    color: colors.accent,
  },
  rightLabel: {
    paddingHorizontal: 6,
  },
  rightLabelText: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.textSecondary,
  },
});
