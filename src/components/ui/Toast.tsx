import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import {
  createContext,
  PropsWithChildren,
  useCallback,
  useContext,
  useRef,
  useState,
} from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radii, shadows } from '@/theme';

type ToastContextValue = {
  showToast: (message: string, tone?: 'default' | 'success') => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<'default' | 'success'>('default');
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(-12));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (nextMessage: string, nextTone: 'default' | 'success' = 'default') => {
      if (timer.current) clearTimeout(timer.current);
      setMessage(nextMessage);
      setTone(nextTone);
      opacity.stopAnimation();
      translateY.stopAnimation();
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.spring(translateY, {
          toValue: 0,
          damping: 18,
          stiffness: 220,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]).start();

      timer.current = setTimeout(() => {
        Animated.parallel([
          Animated.timing(opacity, {
            toValue: 0,
            duration: 200,
            useNativeDriver: Platform.OS !== 'web',
          }),
          Animated.timing(translateY, {
            toValue: -8,
            duration: 200,
            useNativeDriver: Platform.OS !== 'web',
          }),
        ]).start(({ finished }) => {
          if (finished) setMessage(null);
        });
      }, 2200);
    },
    [opacity, translateY],
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {message ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.wrap,
            {
              top: insets.top + 10,
              opacity,
              transform: [{ translateY }],
            },
          ]}>
          <BlurView intensity={55} tint="dark" style={styles.panel}>
            <View style={styles.inner}>
              <View style={[styles.icon, tone === 'success' && styles.iconSuccess]}>
                <Ionicons
                  name={tone === 'success' ? 'checkmark' : 'sparkles'}
                  size={13}
                  color={tone === 'success' ? colors.white : colors.accent}
                />
              </View>
              <Text style={styles.text}>{message}</Text>
            </View>
          </BlurView>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 1000,
    alignItems: 'center',
  },
  panel: {
    borderRadius: radii.pill,
    overflow: 'hidden',
    backgroundColor: 'rgba(18, 20, 21, 0.82)',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    ...shadows.nav,
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 18,
  },
  icon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
  },
  iconSuccess: {
    backgroundColor: colors.accent,
  },
  text: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.text,
    letterSpacing: -0.1,
  },
});
