import { useLinkingURL } from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo } from '@/components/brand/Logo';
import { AppText, SerifText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { completeEmailLink } from '@/lib/auth';
import { colors, spacing } from '@/theme';

type Status = 'working' | 'success' | 'info' | 'error';

const NO_LINK = 'Open the confirmation link from your email to continue.';
const BROKEN_LINK = 'That email link could not be completed. Request a new one and try again.';

/**
 * Landing screen for Supabase email links (signup confirmation, email change
 * and password recovery). The link arrives as `radius://auth/confirm` with the
 * session either in the fragment (implicit flow) or as a `?code=` (PKCE).
 */
export default function AuthConfirmScreen() {
  const insets = useSafeAreaInsets();
  const url = useLinkingURL();
  const [state, setState] = useState<{ status: Status; message: string }>(() =>
    url
      ? { status: 'working', message: 'Checking your email link.' }
      : { status: 'error', message: NO_LINK },
  );
  const handledUrl = useRef<string | null>(null);

  useEffect(() => {
    if (!url || handledUrl.current === url) return;
    handledUrl.current = url;

    let active = true;
    completeEmailLink(url)
      .then((result) => {
        if (!active) return;
        if (!result.ok) {
          setState({ status: 'error', message: result.message });
        } else if (result.signedIn) {
          setState({ status: 'success', message: result.message });
        } else {
          // The link was accepted but the session is not established yet,
          // e.g. the first half of a secure email change.
          setState({ status: 'info', message: result.message });
        }
      })
      .catch(() => {
        if (active) setState({ status: 'error', message: BROKEN_LINK });
      });

    return () => {
      active = false;
    };
  }, [url]);

  const isWorking = state.status === 'working';
  const isSuccess = state.status === 'success';
  const isError = state.status === 'error';

  const title = isWorking
    ? 'Confirming your email'
    : isSuccess
      ? "You're in"
      : isError
        ? 'That link did not work'
        : 'One more step';

  return (
    <View
      style={[
        styles.wrap,
        { paddingTop: insets.top + spacing.xxl, paddingBottom: insets.bottom + spacing.xl },
      ]}>
      <View style={styles.body}>
        <Logo width={132} />
        <SerifText size={34} align="center" style={styles.title}>
          {title}
        </SerifText>
        <AppText align="center" color={colors.textSecondary} style={styles.message}>
          {state.message}
        </AppText>
      </View>

      <View style={styles.footer}>
        {isWorking ? (
          <ActivityIndicator color={colors.accent} />
        ) : (
          <Button
            label={isError ? 'Back to sign in' : 'Continue'}
            onPress={() => router.replace(isError ? '/auth' : '/')}
            variant={isError ? 'secondary' : 'primary'}
            fullWidth
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.xl,
    justifyContent: 'space-between',
  },
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  title: {
    marginTop: spacing.lg,
  },
  message: {
    maxWidth: 320,
  },
  footer: {
    minHeight: 56,
    justifyContent: 'center',
  },
});
