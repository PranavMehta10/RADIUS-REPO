import { BlurView } from 'expo-blur';
import { PropsWithChildren } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radii, shadows, spacing } from '@/theme';
import { AppText } from './AppText';
import { IconButton } from './Button';

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  showHandle?: boolean;
  fullHeight?: boolean;
}

export function BottomSheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  style,
  showHandle = true,
  fullHeight = false,
}: BottomSheetProps) {
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close sheet" />
        <View style={[styles.shell, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <BlurView intensity={70} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={styles.tint} />
          <View
            style={[
              styles.panel,
              fullHeight && styles.fullHeight,
              style,
            ]}>
            {showHandle ? <View style={styles.handle} /> : null}
            {title ? (
              <View style={styles.header}>
                <View style={styles.headerCopy}>
                  <AppText variant="h3">{title}</AppText>
                  {subtitle ? (
                    <AppText variant="small" style={styles.headerSubtitle}>
                      {subtitle}
                    </AppText>
                  ) : null}
                </View>
                <IconButton
                  icon="close"
                  size={36}
                  iconSize={18}
                  variant="dark"
                  onPress={onClose}
                  accessibilityLabel="Close"
                />
              </View>
            ) : null}
            {children}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SheetScroll({ children }: PropsWithChildren) {
  return <View style={styles.scrollContent}>{children}</View>;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
  },
  shell: {
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
    borderTopLeftRadius: radii.xl + 4,
    borderTopRightRadius: radii.xl + 4,
    overflow: 'hidden',
    backgroundColor: 'rgba(16, 18, 20, 0.91)',
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.borderStrong,
    ...shadows.nav,
  },
  tint: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(8, 8, 8, 0.34)',
  },
  panel: {
    maxHeight: '88%',
    paddingHorizontal: spacing.lg,
    paddingTop: 8,
  },
  fullHeight: {
    height: '88%',
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignSelf: 'center',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  headerCopy: {
    flex: 1,
    gap: 4,
  },
  headerSubtitle: {
    color: colors.textMuted,
  },
  scrollContent: {
    paddingBottom: spacing.md,
  },
});
