import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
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

import { AppText, SerifText } from '@/components/ui/AppText';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { Button, IconButton } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Stars } from '@/components/ui/Stars';
import { useToast } from '@/components/ui/Toast';
import { getBusiness } from '@/data/businesses';
import { images } from '@/data/images';
import { isBusinessId } from '@/lib/businessModel';
import { fetchPublicBusiness } from '@/lib/businessApi';
import { useApp } from '@/lib/AppContext';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';
import type { Business, ImageRef, Review } from '@/types';

const RATING_LABELS: Record<number, string> = {
  0: 'Tap to rate your visit',
  1: 'Not for me',
  2: 'Could be better',
  3: 'A good time',
  4: 'Really loved it',
  5: 'One to remember',
};

export default function NewReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Demo listings still live in the bundled catalogue; live ids come from Supabase.
  const liveBusinessId = id && isBusinessId(id) ? id : null;
  const [business, setBusiness] = useState<Business | null>(() =>
    id && !liveBusinessId ? (getBusiness(id) ?? null) : null,
  );

  useEffect(() => {
    if (!liveBusinessId) return;
    fetchPublicBusiness(liveBusinessId)
      .then((result) => setBusiness(result.business))
      .catch(() => setBusiness(null));
  }, [liveBusinessId]);
  const insets = useSafeAreaInsets();
  // The business id lives in the query string, so preserve it in the redirect.
  const { ready } = useRequireAuth(id ? `/review/new?id=${encodeURIComponent(id)}` : undefined);
  const { profile, addReview, haptic } = useApp();
  const { showToast } = useToast();
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [favoriteDish, setFavoriteDish] = useState('');
  const [verified, setVerified] = useState(true);
  const [assetUri, setAssetUri] = useState<string | null>(null);
  const [assetType, setAssetType] = useState<'image' | 'video'>('image');
  const [submitting, setSubmitting] = useState(false);

  if (!ready) return null;

  if (!business) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 80, paddingHorizontal: spacing.lg }]}>
        <SerifText size={34}>Place not found.</SerifText>
        <Button label="Go back" onPress={() => router.back()} style={{ marginTop: 18 }} />
      </View>
    );
  }

  const canSubmit = rating > 0 && text.trim().length >= 8;

  const pickMedia = async (type: 'image' | 'video') => {
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          showToast('Photo access is needed to attach local media');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: type === 'image' ? ['images'] : ['videos'],
        allowsEditing: false,
        quality: 0.82,
      });
      if (!result.canceled && result.assets[0]) {
        setAssetUri(result.assets[0].uri);
        setAssetType(type === 'image' ? 'image' : 'video');
        haptic();
      }
    } catch {
      showToast('Could not open your library in this preview');
    }
  };

  const submit = () => {
    if (!canSubmit) {
      showToast('Add a star rating and a few words first');
      return;
    }
    setSubmitting(true);
    setTimeout(() => {
      const review: Review = {
        id: `review-${Date.now()}`,
        businessId: business.id,
        authorName: profile.name,
        authorAvatar: profile.avatar ?? images.avatar2,
        rating,
        dateLabel: 'Just now',
        text: text.trim(),
        media: (assetUri as ImageRef | null) ?? undefined,
        isVideo: assetUri ? assetType === 'video' : undefined,
        verified,
        likes: 0,
        favoriteDish: favoriteDish.trim() || undefined,
      };
      addReview(review);
      haptic('success');
      setSubmitting(false);
      showToast('Review published to this demo', 'success');
      router.back();
    }, 850);
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton
          icon="close"
          size={40}
          variant="dark"
          accessibilityLabel="Close review"
          onPress={() => router.back()}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">Write a review</AppText>
          <AppText style={styles.headerHint}>DEMO · STORED ON DEVICE</AppText>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 126 + insets.bottom },
        ]}>
        <View style={styles.businessRow}>
          <Image source={business.cover} style={styles.businessImage} contentFit="cover" />
          <View style={styles.businessCopy}>
            <AppText style={styles.businessEyebrow}>{business.categoryLabel.toUpperCase()}</AppText>
            <AppText style={styles.businessName}>{business.name}</AppText>
            <AppText style={styles.businessMeta}>
              {business.neighborhood}, {business.city}
            </AppText>
          </View>
          <ProfileAvatar size={38} />
        </View>

        <View style={styles.heading}>
          <AppText style={styles.eyebrow}>HOW WAS IT?</AppText>
          <SerifText size={33} lineHeight={36}>
            Tell the room{'\n'}what you <SerifText size={33} italic color={colors.accent}>found.</SerifText>
          </SerifText>
        </View>

        <View style={styles.ratingCard}>
          <Stars value={rating} onChange={setRating} size={34} gap={10} />
          <AppText style={styles.ratingLabel}>{RATING_LABELS[rating]}</AppText>
        </View>

        <View style={styles.block}>
          <View style={styles.labelRow}>
            <AppText style={styles.blockLabel}>Your review</AppText>
            <AppText style={styles.charCount}>{text.length}/600</AppText>
          </View>
          <View style={styles.textArea}>
            <TextInput
              value={text}
              onChangeText={(value) => setText(value.slice(0, 600))}
              placeholder="What did you order? How was the room, the service, the light? The details help."
              placeholderTextColor={colors.textMuted}
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              multiline
              textAlignVertical="top"
              style={styles.textInput}
            />
          </View>
        </View>

        <View style={styles.block}>
          <FormField
            label="Favourite dish or drink"
            value={favoriteDish}
            onChangeText={setFavoriteDish}
            placeholder="e.g. Miso black cod"
          />
        </View>

        <View style={styles.block}>
          <AppText style={styles.blockLabel}>Add a photo or video</AppText>
          <View style={styles.mediaRow}>
            <MediaButton
              icon="image-outline"
              label="Photo"
              onPress={() => pickMedia('image')}
              active={Boolean(assetUri) && assetType === 'image'}
            />
            <MediaButton
              icon="videocam-outline"
              label="Video"
              onPress={() => pickMedia('video')}
              active={Boolean(assetUri) && assetType === 'video'}
            />
          </View>
          {assetUri ? (
            <View style={styles.preview}>
              {assetType === 'image' ? (
                <Image source={{ uri: assetUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <View style={styles.videoPreview}>
                  <Ionicons name="videocam" size={24} color={colors.accent} />
                  <AppText style={styles.videoPreviewText}>Local video attached</AppText>
                  <AppText style={styles.videoPreviewHint}>Preview playback is not available here</AppText>
                </View>
              )}
              <Pressable
                onPress={() => setAssetUri(null)}
                style={styles.removeMedia}
                accessibilityRole="button"
                accessibilityLabel="Remove attached media">
                <Ionicons name="close" size={13} color={colors.text} />
              </Pressable>
            </View>
          ) : null}
          <AppText style={styles.mediaHint}>
            Media is picked from your library and stays on this device. Nothing is uploaded.
          </AppText>
        </View>

        <Pressable
          onPress={() => setVerified((current) => !current)}
          style={styles.verifiedRow}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: verified }}>
          <View style={[styles.checkbox, verified && styles.checkboxActive]}>
            {verified ? <Ionicons name="checkmark" size={13} color={colors.white} /> : null}
          </View>
          <View style={styles.verifiedCopy}>
            <AppText style={styles.verifiedTitle}>I visited this place</AppText>
            <AppText style={styles.verifiedHint}>
              Adds a self-attested “verified visit” label for this demo.
            </AppText>
          </View>
        </Pressable>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Reviews are published locally to your demo account. They are not sent to the business and
            do not affect live ratings.
          </AppText>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <Button
          label="Publish review"
          icon="arrow-forward"
          fullWidth
          loading={submitting}
          disabled={!canSubmit}
          onPress={submit}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function MediaButton({
  icon,
  label,
  active,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.mediaButton, active && styles.mediaButtonActive]}
      accessibilityRole="button">
      <Ionicons name={icon} size={18} color={active ? colors.white : colors.textSecondary} />
      <AppText style={[styles.mediaButtonText, active && { color: colors.white }]}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: 8,
  },
  headerCopy: {
    alignItems: 'center',
    gap: 2,
  },
  headerHint: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 1,
    color: colors.accent,
  },
  headerSpacer: {
    width: 40,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: 8,
  },
  businessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    paddingRight: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  businessImage: {
    width: 56,
    height: 62,
    borderRadius: 12,
  },
  businessCopy: {
    flex: 1,
    gap: 2,
  },
  businessEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.accent,
  },
  businessName: {
    fontFamily: fonts.bold,
    fontSize: 13.5,
    color: colors.text,
  },
  businessMeta: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  heading: {
    marginTop: 26,
    gap: 7,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.5,
    color: colors.accent,
  },
  ratingCard: {
    alignItems: 'center',
    gap: 10,
    marginTop: 22,
    paddingVertical: 22,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  ratingLabel: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  block: {
    marginTop: 22,
    gap: 9,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  blockLabel: {
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  charCount: {
    fontFamily: fonts.medium,
    fontSize: 8,
    color: colors.textMuted,
  },
  textArea: {
    minHeight: 140,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 13,
  },
  textInput: {
    minHeight: 112,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.text,
  },
  mediaRow: {
    flexDirection: 'row',
    gap: 8,
  },
  mediaButton: {
    flex: 1,
    height: 46,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  mediaButtonActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  mediaButtonText: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  preview: {
    height: 190,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 2,
  },
  videoPreview: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  videoPreviewText: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  videoPreviewHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.textMuted,
  },
  removeMedia: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(8,8,8,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginTop: 24,
    padding: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  verifiedCopy: {
    flex: 1,
    gap: 2,
  },
  verifiedTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  verifiedHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13,
    color: colors.textMuted,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 22,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  demoText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    backgroundColor: 'rgba(10,8,8,0.97)',
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
