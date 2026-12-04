import { Ionicons } from '@expo/vector-icons';
import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import {
  Oswald_500Medium,
  Oswald_600SemiBold,
  Oswald_700Bold,
} from '@expo-google-fonts/oswald';
import { useFonts } from 'expo-font';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppProvider } from '@/lib/AppContext';
import { ToastProvider } from '@/components/ui/Toast';
import { colors, fonts, layout } from '@/theme';
import { Wordmark } from '@/components/ui/Wordmark';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
    Oswald_500Medium,
    Oswald_600SemiBold,
    Oswald_700Bold,
  });

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={styles.gestureRoot}>
      <SafeAreaProvider>
        <View style={styles.desktopBackdrop}>
          <View style={styles.appFrame}>
          <AppProvider>
            <ToastProvider>
              <StatusBar style="light" />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.background },
                  animation: 'slide_from_right',
                }}>
                <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
                <Stack.Screen
                  name="search"
                  options={{ animation: 'fade_from_bottom', gestureEnabled: true }}
                />
                <Stack.Screen
                  name="location"
                  options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
                />
                <Stack.Screen name="business/[id]" />
                <Stack.Screen
                  name="book/[id]"
                  options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
                />
                <Stack.Screen
                  name="booking-confirmed"
                  options={{ animation: 'fade', gestureEnabled: false }}
                />
                <Stack.Screen
                  name="checkout/[id]"
                  options={{ animation: 'slide_from_right', gestureEnabled: false }}
                />
                <Stack.Screen
                  name="review/new"
                  options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
                />
                <Stack.Screen
                  name="auth"
                  options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
                />
                <Stack.Screen
                  name="auth/confirm"
                  options={{ animation: 'fade', gestureEnabled: false }}
                />
                <Stack.Screen name="settings" />
                <Stack.Screen name="notifications" />
                <Stack.Screen name="category/[slug]" />
                <Stack.Screen name="me/saved" />
                <Stack.Screen name="me/edit-profile" />
                <Stack.Screen name="me/bookings" />
                <Stack.Screen name="me/reviews" />
                <Stack.Screen name="me/orders" />
                <Stack.Screen name="me/rewards" />
                <Stack.Screen
                  name="business/manage"
                  options={{ animation: 'fade' }}
                />
                <Stack.Screen name="business/edit" />
                <Stack.Screen name="business/menu" />
                <Stack.Screen name="business/new-offer" options={{ presentation: 'modal' }} />
              </Stack>
            </ToastProvider>
          </AppProvider>
          </View>
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function ErrorFallback({ error, retry }: ErrorBoundaryProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.errorWrap, { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 }]}>
      <Wordmark />
      <Ionicons name="warning-outline" size={34} color={colors.accent} />
      <Text style={styles.errorTitle}>Something slipped off the table</Text>
      <Text style={styles.errorMessage}>{error.message}</Text>
      <Pressable style={styles.retryButton} onPress={retry}>
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

RootLayout.ErrorBoundary = ErrorFallback;

const styles = StyleSheet.create({
  gestureRoot: {
    flex: 1,
  },
  desktopBackdrop: {
    flex: 1,
    backgroundColor: colors.backgroundDeep,
    alignItems: 'center',
  },
  appFrame: {
    flex: 1,
    width: '100%',
    maxWidth: layout.maxWidth,
    backgroundColor: colors.background,
    overflow: 'hidden',
    ...(Platform.OS === 'web'
      ? ({ boxShadow: '0 30px 90px rgba(0,0,0,0.5)' } as object)
      : {}),
  },
  errorWrap: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: 28,
    gap: 18,
    justifyContent: 'center',
  },
  errorTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 25,
    color: colors.text,
    letterSpacing: -0.5,
  },
  errorMessage: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  retryButton: {
    alignSelf: 'flex-start',
    backgroundColor: colors.accent,
    borderRadius: 999,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  retryText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.white,
  },
});
