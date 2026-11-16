import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo } from '@/components/brand/Logo';
import { AppText, SerifText } from '@/components/ui/AppText';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { ToggleRow } from '@/components/ui/ToggleRow';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/lib/AppContext';
import { colors, fonts, radii, spacing } from '@/theme';

const PREFERENCES = [
  {
    key: 'notifications' as const,
    icon: 'notifications-outline' as const,
    label: 'Push notifications',
    description: 'New places, offers and plans near you',
  },
  {
    key: 'bookingReminders' as const,
    icon: 'calendar-outline' as const,
    label: 'Booking reminders',
    description: 'A nudge before every demo reservation',
  },
  {
    key: 'haptics' as const,
    icon: 'phone-portrait-outline' as const,
    label: 'Haptic feedback',
    description: 'Subtle taps on saves, likes and bookings',
  },
  {
    key: 'nearbySuggestions' as const,
    icon: 'location-outline' as const,
    label: 'Nearby suggestions',
    description: 'Let RADIUS use your chosen area for discovery',
  },
];

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const {
    isAuthenticated,
    profile,
    preferences,
    updateProfile,
    updatePreference,
    signOut,
    haptic,
  } = useApp();
  const { showToast } = useToast();
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email);
  const [phone, setPhone] = useState(profile.phone);
  const [saving, setSaving] = useState(false);
  const [syncedProfile, setSyncedProfile] = useState({
    name: profile.name,
    email: profile.email,
    phone: profile.phone,
  });

  // The profile row can arrive just after this screen mounts (session
  // restoration or signing in from the guest state), so align the fields when
  // the authenticated identity changes. Adjusting state during render is the
  // React-recommended alternative to a synchronising effect here.
  if (
    syncedProfile.name !== profile.name ||
    syncedProfile.email !== profile.email ||
    syncedProfile.phone !== profile.phone
  ) {
    setSyncedProfile({ name: profile.name, email: profile.email, phone: profile.phone });
    setName(profile.name);
    setEmail(profile.email);
    setPhone(profile.phone);
  }

  const dirty =
    name.trim() !== profile.name ||
    email.trim() !== profile.email ||
    phone.trim() !== profile.phone;

  const save = async () => {
    if (name.trim().length < 2) {
      showToast('Add your name before saving');
      return;
    }
    if (!email.includes('@')) {
      showToast('Add a valid email address');
      return;
    }
    setSaving(true);
    const result = await updateProfile({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
    });
    setSaving(false);

    if (!result.ok) {
      showToast(result.message ?? 'Could not save your profile');
      return;
    }

    haptic('success');
    if (result.requiresEmailConfirmation) {
      showToast(result.message ?? 'Check your inbox to confirm your new email', 'success');
      return;
    }
    showToast('Profile saved', 'success');
  };

  const signOutNow = async () => {
    const result = await signOut();
    haptic();
    showToast(result.ok ? 'Signed out' : result.message ?? 'Signed out on this device');
    router.back();
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingTop: insets.top }}>
        <ScreenHeader title="Settings" onBack={() => router.back()} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR ACCOUNT</AppText>
          <SerifText size={35} lineHeight={38}>
            Make it feel{'\n'}
            <SerifText size={35} italic color={colors.accent}>
              like yours.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Profile details, reminders and the small preferences that shape your radius.
          </AppText>
        </View>

        {!isAuthenticated ? (
          <View style={styles.guestCard}>
            <View style={styles.guestIcon}>
              <Ionicons name="person-outline" size={20} color={colors.accent} />
            </View>
            <View style={styles.guestCopy}>
              <AppText style={styles.guestTitle}>You are browsing as a guest</AppText>
              <AppText style={styles.guestText}>
                Sign in to save places, keep bookings and publish reviews.
              </AppText>
            </View>
            <Button label="Sign in" size="sm" onPress={() => router.push('/auth')} />
          </View>
        ) : (
          <>
            <View style={styles.identityRow}>
              <ProfileAvatar size={58} ring />
              <View style={styles.identityCopy}>
                <AppText style={styles.identityName}>{profile.name}</AppText>
                <AppText style={styles.identityMeta}>
                  {profile.tier} · {profile.points} points
                </AppText>
              </View>
              <View style={styles.memberPill}>
                <AppText style={styles.memberPillText}>MEMBER</AppText>
              </View>
            </View>

            <SettingsSection eyebrow="Profile" title="The basics">
              <View style={styles.formCard}>
                <FormField
                  label="Full name"
                  value={name}
                  onChangeText={setName}
                  placeholder="Your name"
                  autoCapitalize="words"
                />
                <FormField
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                <FormField
                  label="Phone"
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="+91 98765 43210"
                  keyboardType="phone-pad"
                />
                <Button
                  label={dirty ? 'Save changes' : 'Saved'}
                  icon={dirty ? 'checkmark' : 'checkmark-circle'}
                  size="sm"
                  fullWidth
                  disabled={!dirty}
                  loading={saving}
                  onPress={save}
                />
              </View>
            </SettingsSection>
          </>
        )}

        <SettingsSection
          eyebrow="Preferences"
          title="How RADIUS behaves"
          subtitle="Stored locally for this demonstration.">
          <View style={styles.toggleCard}>
            {PREFERENCES.map((preference, index) => (
              <View
                key={preference.key}
                style={[
                  styles.toggleWrap,
                  index !== PREFERENCES.length - 1 && styles.toggleBorder,
                ]}>
                <ToggleRow
                  icon={preference.icon}
                  label={preference.label}
                  description={preference.description}
                  value={preferences[preference.key]}
                  onValueChange={(value) => {
                    updatePreference(preference.key, value);
                    haptic();
                  }}
                />
              </View>
            ))}
          </View>
        </SettingsSection>

        <SettingsSection eyebrow="Discovery" title="Your radius">
          <View style={styles.listCard}>
            <SettingsRow
              icon="location-outline"
              label="Primary area"
              value={profile.city}
              onPress={() => router.push('/location')}
            />
            <SettingsRow
              icon="navigate-outline"
              label="Distance units"
              value="Kilometres"
              onPress={() => showToast('Units are fixed to kilometres in this demo')}
            />
            <SettingsRow
              icon="language-outline"
              label="Language"
              value="English (India)"
              onPress={() => showToast('Language switching is simulated')}
            />
            <SettingsRow
              icon="moon-outline"
              label="Appearance"
              value="Midnight"
              onPress={() => showToast('RADIUS is designed for its midnight theme')}
              last
            />
          </View>
        </SettingsSection>

        <SettingsSection eyebrow="Privacy & data" title="What stays here">
          <View style={styles.listCard}>
            <SettingsRow
              icon="shield-checkmark-outline"
              label="Privacy controls"
              value="Demo"
              onPress={() => showToast('Privacy controls are illustrative in this demo')}
            />
            <SettingsRow
              icon="download-outline"
              label="Export my data"
              value="JSON"
              onPress={() => showToast('Export is simulated — nothing is downloaded')}
            />
            <SettingsRow
              icon="trash-outline"
              label="Clear local demo data"
              value="Reset"
              danger
              onPress={() => showToast('Data clearing is disabled in this preview build')}
              last
            />
          </View>
          <View style={styles.privacyNote}>
            <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
            <AppText style={styles.privacyText}>
              Your account and profile details are stored in Supabase. Saved places, reviews,
              bookings and preferences still live in AsyncStorage on this device until those
              features are connected.
            </AppText>
          </View>
        </SettingsSection>

        <SettingsSection eyebrow="About" title="The fine print">
          <View style={styles.aboutCard}>
            <View style={styles.aboutBrand}>
              <Logo width={168} />
              <AppText style={styles.aboutBrandText}>
                Local discovery, rooms worth planning around and the tables you keep.
              </AppText>
            </View>
            <View style={styles.aboutDivider} />
            <View style={styles.aboutRow}>
              <AppText style={styles.aboutLabel}>App</AppText>
              <AppText style={styles.aboutValue}>RADIUS · Demonstration</AppText>
            </View>
            <View style={styles.aboutDivider} />
            <View style={styles.aboutRow}>
              <AppText style={styles.aboutLabel}>Version</AppText>
              <AppText style={styles.aboutValue}>1.0.0 · Expo SDK 58</AppText>
            </View>
            <View style={styles.aboutDivider} />
            <View style={styles.aboutRow}>
              <AppText style={styles.aboutLabel}>Build</AppText>
              <AppText style={styles.aboutValue}>Local preview · sample catalogue</AppText>
            </View>
            <Pressable
              style={styles.aboutLink}
              onPress={() => router.push('/notifications')}
              accessibilityRole="button">
              <AppText style={styles.aboutLinkText}>Notification centre</AppText>
              <Ionicons name="arrow-forward" size={13} color={colors.textSecondary} />
            </Pressable>
          </View>
        </SettingsSection>

        {isAuthenticated ? (
          <Button
            label="Sign out"
            icon="log-out-outline"
            iconPosition="left"
            variant="danger"
            fullWidth
            onPress={signOutNow}
            style={styles.signOut}
          />
        ) : null}

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Profile details sync with your RADIUS account. Discovery preferences, privacy and export
            actions remain local demonstrations.
          </AppText>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SettingsSection({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <AppText style={styles.sectionEyebrow}>{eyebrow.toUpperCase()}</AppText>
        <AppText style={styles.sectionTitle}>{title}</AppText>
        {subtitle ? <AppText style={styles.sectionSubtitle}>{subtitle}</AppText> : null}
      </View>
      {children}
    </View>
  );
}

function SettingsRow({
  icon,
  label,
  value,
  onPress,
  danger = false,
  last = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  onPress: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.row,
        !last && styles.rowBorder,
        pressed && { opacity: 0.7 },
      ]}>
      <View style={[styles.rowIcon, danger && styles.rowIconDanger]}>
        <Ionicons name={icon} size={16} color={danger ? colors.danger : colors.textSecondary} />
      </View>
      <AppText style={[styles.rowLabel, danger && { color: colors.danger }]}>{label}</AppText>
      <AppText style={styles.rowValue}>{value}</AppText>
      <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.lg,
  },
  hero: {
    paddingTop: 14,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.7,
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
  guestCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 24,
    padding: 14,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  guestIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestCopy: {
    flex: 1,
    gap: 2,
  },
  guestTitle: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  guestText: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    marginTop: 24,
    padding: 14,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  identityCopy: {
    flex: 1,
    gap: 3,
  },
  identityName: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.text,
  },
  identityMeta: {
    fontFamily: fonts.regular,
    fontSize: 10,
    color: colors.textMuted,
  },
  memberPill: {
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.26)',
    backgroundColor: colors.accentFaint,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  memberPillText: {
    fontFamily: fonts.extrabold,
    fontSize: 6.5,
    letterSpacing: 0.9,
    color: colors.accent,
  },
  section: {
    marginTop: 30,
    gap: 12,
  },
  sectionHead: {
    gap: 3,
  },
  sectionEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.3,
    color: colors.accent,
  },
  sectionTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    letterSpacing: -0.3,
    color: colors.text,
  },
  sectionSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 10,
    color: colors.textMuted,
  },
  formCard: {
    gap: 14,
    padding: 15,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  toggleCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    paddingHorizontal: 14,
  },
  toggleWrap: {
    paddingVertical: 2,
  },
  toggleBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  listCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 13,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowIconDanger: {
    backgroundColor: colors.dangerSoft,
  },
  rowLabel: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  rowValue: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.textMuted,
  },
  privacyNote: {
    flexDirection: 'row',
    gap: 7,
    paddingHorizontal: 2,
  },
  privacyText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
  aboutCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    padding: 15,
  },
  aboutBrand: {
    alignItems: 'flex-start',
    gap: 12,
  },
  aboutBrandText: {
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 16,
    color: colors.textSecondary,
    maxWidth: 300,
  },
  aboutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  aboutLabel: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.textMuted,
  },
  aboutValue: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.text,
    flexShrink: 1,
    textAlign: 'right',
  },
  aboutDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 11,
  },
  aboutLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  aboutLinkText: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  signOut: {
    marginTop: 28,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 24,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  demoText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
});
