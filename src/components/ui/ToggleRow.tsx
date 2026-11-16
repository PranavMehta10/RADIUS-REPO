import { Ionicons } from '@expo/vector-icons';
import { ComponentProps } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { colors, fonts, spacing } from '@/theme';
import { AppText } from './AppText';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

interface ToggleRowProps {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  icon?: IoniconName;
}

export function ToggleRow({ label, description, value, onValueChange, icon }: ToggleRowProps) {
  return (
    <View style={styles.row}>
      {icon ? (
        <View style={styles.icon}>
          <Ionicons name={icon} size={16} color={colors.textSecondary} />
        </View>
      ) : null}
      <View style={styles.copy}>
        <AppText style={styles.label}>{label}</AppText>
        {description ? <AppText style={styles.description}>{description}</AppText> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.surfaceRaised, true: 'rgba(208,0,50,0.34)' }}
        thumbColor={value ? colors.accent : colors.textMuted}
        ios_backgroundColor={colors.surfaceRaised}
        accessibilityLabel={label}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 13,
  },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.text,
  },
  description: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
    color: colors.textMuted,
  },
});
