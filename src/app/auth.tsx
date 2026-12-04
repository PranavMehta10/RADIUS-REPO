import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo } from '@/components/brand/Logo';
import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/lib/AppContext';
import { requestPasswordReset } from '@/lib/auth';
import { isSupabaseConfigured, supabaseConfigError } from '@/lib/supabase';
import { colors, fonts, radii, spacing } from '@/theme';

type Mode = 'signin' | 'create';

export default function AuthScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ redirect?: string }>();
  const { profile, signIn, signUp, haptic } = useApp();
  const { showToast } = useToast();
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState(profile.name === 'Guest' ? '' : profile.name);
  const [email, setEmail] = useState(profile.email);
  const [phone, setPhone] = useState(profile.phone);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isCreate = mode === 'create';
  const valid =
    (isCreate ? name.trim().length > 1 : true) &&
    email.includes('@') &&
    email.includes('.') &&
    password.length >= 6;

  const finish = () => {
    const redirect =
      typeof params.redirect === 'string' && params.redirect.startsWith('/')
        ? params.redirect
        : null;

    if (redirect) router.replace(redirect as Href);
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const submit = async () => {
    if (!valid) {
      setError('Check your name, email and password first. Passwords need at least 6 characters.');
      return;
    }
    if (!isSupabaseConfigured) {
      setError(supabaseConfigError ?? 'Supabase is not configured for this build.');
      return;
    }

    setError(null);
    setSubmitting(true);
    const result = isCreate
      ? await signUp({
          email: email.trim(),
          password,
          name: name.trim(),
          phone: phone.trim(),
        })
      : await signIn({ email: email.trim(), password });
    setSubmitting(false);

    if (!result.ok) {
      setError(result.message ?? 'Could not complete that request. Please try again.');
      return;
    }

    haptic('success');

    if (result.requiresEmailConfirmation) {
      setMode('signin');
      setPassword('');
      setError(result.message ?? 'Check your email to confirm your account, then sign in.');
      showToast('Check your email to confirm your account', 'success');
      return;
    }

    showToast(isCreate ? 'Account created' : 'Welcome back', 'success');
    finish();
  };

  const resetPassword = async () => {
    if (!email.includes('@') || !email.includes('.')) {
      showToast('Enter your email address first');
      return;
    }
    if (!isSupabaseConfigured) {
      setError(supabaseConfigError ?? 'Supabase is not configured for this build.');
      return;
    }

    setError(null);
    setResetting(true);
    const result = await requestPasswordReset(email);
    setResetting(false);

    if (!result.ok) {
      setError(result.message ?? 'Could not send the reset email.');
      return;
    }
    showToast(result.message ?? 'Password reset email sent', 'success');
  };

  const continueAsGuest = () => {
    haptic('medium');
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <LinearGradient
        colors={['rgba(208,0,50,0.16)', 'rgba(8,8,8,0)']}
        style={styles.glow}
        pointerEvents="none"
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 34 },
        ]}>
        <View style={styles.hero}>
          <Logo width={216} style={styles.heroLogo} />
          <AppText style={styles.eyebrow}>WELCOME TO RADIUS</AppText>
          <SerifText size={44} lineHeight={46}>
            Find your{'\n'}
            <SerifText size={44} italic color={colors.accent}>
              radius.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            One account for the tables you book, the places you keep and the reels you share.
          </AppText>
        </View>

        <View style={styles.modeRow}>
          <ModeButton
            label="Sign in"
            icon="log-in-outline"
            active={!isCreate}
            onPress={() => {
              setMode('signin');
              setError(null);
            }}
          />
          <ModeButton
            label="Create account"
            icon="sparkles-outline"
            active={isCreate}
            onPress={() => {
              setMode('create');
              setError(null);
            }}
          />
        </View>

        <View style={styles.socialRow}>
          <SocialButton
            label="Apple"
            icon="logo-apple"
            onPress={() => showToast('Apple sign-in is coming soon')}
          />
          <SocialButton
            label="Google"
            icon="logo-google"
            onPress={() => showToast('Google sign-in is coming soon')}
          />
        </View>

        <View style={styles.dividerRow}>
          <View style={styles.divider} />
          <AppText style={styles.dividerText}>OR WITH EMAIL</AppText>
          <View style={styles.divider} />
        </View>

        <View style={styles.form}>
          {isCreate ? (
            <AuthField
              label="Full name"
              icon="person-outline"
              value={name}
              onChangeText={setName}
              placeholder="Your name"
              autoCapitalize="words"
            />
          ) : null}
          <AuthField
            label="Email"
            icon="mail-outline"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
          />
          {isCreate ? (
            <AuthField
              label="Phone"
              icon="call-outline"
              value={phone}
              onChangeText={setPhone}
              placeholder="+91 98765 43210"
              keyboardType="phone-pad"
            />
          ) : null}
          <AuthField
            label="Password"
            icon="lock-closed-outline"
            value={password}
            onChangeText={setPassword}
            placeholder={isCreate ? 'At least 6 characters' : 'Your password'}
            secureTextEntry
            autoComplete={isCreate ? 'new-password' : 'current-password'}
          />
          {!isCreate ? (
            <Pressable onPress={resetPassword} style={styles.forgot} disabled={resetting}>
              <AppText style={styles.forgotText}>
                {resetting ? 'Sending reset link…' : 'Forgot password?'}
              </AppText>
            </Pressable>
          ) : null}
        </View>

        {error ? (
          <View style={styles.errorBox} accessibilityLiveRegion="polite">
            <Ionicons name="alert-circle-outline" size={16} color={colors.accentHot} />
            <AppText style={styles.errorText}>{error}</AppText>
          </View>
        ) : null}

        <Button
          label={isCreate ? 'Create account' : 'Sign in'}
          icon="arrow-forward"
          fullWidth
          loading={submitting}
          disabled={!valid || submitting}
          onPress={submit}
          style={styles.submit}
        />

        <Pressable style={styles.demoButton} onPress={continueAsGuest} accessibilityRole="button">
          <Ionicons name="compass-outline" size={15} color={colors.accent} />
          <AppText style={styles.demoButtonText}>Continue browsing as a guest</AppText>
        </Pressable>

        <View style={styles.legal}>
          <Ionicons name="shield-checkmark-outline" size={13} color={colors.textMuted} />
          <AppText style={styles.legalText}>
            Accounts are secured by Supabase Auth. Your email and password are sent directly to the
            RADIUS project — never stored in this app. Discoveries, bookings and preferences remain
            on this device for now.
          </AppText>
        </View>

        <AppText style={styles.terms}>
          By continuing you agree to the Terms and Privacy Policy of RADIUS.
        </AppText>
      </ScrollView>
      <View
        style={[styles.topBar, styles.topBarFloating, { top: insets.top + 8 }]}>
        <IconButton
          icon="close"
          size={40}
          variant="dark"
          accessibilityLabel="Close sign in"
          onPress={() => router.back()}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function ModeButton({
  label,
  icon,
  active,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      style={[styles.mode, active && styles.modeActive]}>
      <Ionicons name={icon} size={15} color={active ? colors.white : colors.textSecondary} />
      <AppText style={[styles.modeText, active && { color: colors.white }]}>{label}</AppText>
    </Pressable>
  );
}

function SocialButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.social, pressed && { opacity: 0.75 }]}>
      <Ionicons name={icon} size={19} color={colors.text} />
      <AppText style={styles.socialText}>{label}</AppText>
    </Pressable>
  );
}

function AuthField({
  label,
  icon,
  ...rest
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
} & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.fieldWrap}>
      <AppText style={styles.fieldLabel}>{label}</AppText>
      <View style={styles.field}>
        <Ionicons name={icon} size={17} color={colors.textMuted} />
        <TextInput
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          style={styles.input}
          {...rest}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  glow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 460,
  },
  content: {
    paddingHorizontal: spacing.lg,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  topBarFloating: {
    position: 'absolute',
    right: spacing.lg,
    zIndex: 2,
  },
  hero: {
    marginTop: 28,
  },
  heroLogo: {
    marginBottom: 26,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.8,
    color: colors.accent,
    marginBottom: 12,
  },
  lede: {
    marginTop: 12,
    maxWidth: 360,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 26,
  },
  mode: {
    flex: 1,
    height: 46,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  modeActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  modeText: {
    fontFamily: fonts.bold,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  socialRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  social: {
    flex: 1,
    height: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  socialText: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 24,
  },
  divider: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  dividerText: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 1.2,
    color: colors.textMuted,
  },
  form: {
    marginTop: 20,
    gap: 14,
  },
  fieldWrap: {
    gap: 7,
  },
  fieldLabel: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  field: {
    minHeight: 52,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    gap: 10,
  },
  input: {
    flex: 1,
    minHeight: 50,
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.text,
    paddingVertical: 0,
  },
  forgot: {
    alignSelf: 'flex-end',
    paddingVertical: 2,
  },
  forgotText: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  errorBox: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'rgba(255,90,60,0.35)',
    backgroundColor: 'rgba(255,90,60,0.08)',
  },
  errorText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 16,
    color: colors.text,
  },
  submit: {
    marginTop: 22,
  },
  demoButton: {
    marginTop: 12,
    height: 48,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.24)',
    backgroundColor: colors.accentFaint,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  demoButtonText: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  legal: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 24,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  legalText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
  terms: {
    marginTop: 12,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
