import { Ionicons } from '@expo/vector-icons';
import { ComponentProps, PropsWithChildren } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { colors, fonts, spacing } from '@/theme';
import { IconButton } from './Button';
import { AppText } from './AppText';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

interface ScreenHeaderProps {
  title?: string;
  onBack?: () => void;
  rightIcon?: IoniconName;
  onRightPress?: () => void;
  rightAccessibilityLabel?: string;
  transparent?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

export function ScreenHeader({
  title,
  onBack,
  rightIcon,
  onRightPress,
  rightAccessibilityLabel = 'Action',
  transparent = false,
  style,
  children,
}: PropsWithChildren<ScreenHeaderProps>) {
  return (
    <View style={[styles.wrap, transparent && styles.transparent, style]}>
      <View style={styles.side}>
        {onBack ? (
          <IconButton
            icon="arrow-back"
            onPress={onBack}
            accessibilityLabel="Go back"
            variant="glass"
            size={42}
          />
        ) : null}
      </View>
      <View style={styles.center}>
        {title ? (
          <AppText align="center" style={styles.title}>
            {title}
          </AppText>
        ) : null}
        {children}
      </View>
      <View style={[styles.side, styles.right]}>
        {rightIcon && onRightPress ? (
          <IconButton
            icon={rightIcon}
            onPress={onRightPress}
            accessibilityLabel={rightAccessibilityLabel}
            variant="glass"
            size={42}
          />
        ) : null}
      </View>
    </View>
  );
}

export function Section({
  title,
  children,
  action,
}: PropsWithChildren<{ title: string; action?: React.ReactNode }>) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionTitleRow}>
        <AppText variant="label" style={styles.sectionLabel}>
          {title}
        </AppText>
        {action}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    backgroundColor: colors.background,
  },
  transparent: {
    backgroundColor: 'transparent',
  },
  side: {
    width: 48,
  },
  right: {
    alignItems: 'flex-end',
  },
  center: {
    flex: 1,
    alignItems: 'center',
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 21,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.text,
  },
  section: {
    paddingHorizontal: spacing.lg,
    gap: 12,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionLabel: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 1.4,
    color: colors.textSecondary,
  },
});
