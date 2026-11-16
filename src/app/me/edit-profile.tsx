import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/lib/AppContext';
import { removePicture, storePicture, type PictureAsset } from '@/lib/profileImage';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';
import type { AvatarCrop } from '@/types';

const VIEW = 216;
const MIN_SCALE = 1;
const MAX_SCALE = 3;

export default function EditProfileScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth();
  const { profile, updateProfile, haptic, authUserId } = useApp();
  const { showToast } = useToast();

  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email);
  const [phone, setPhone] = useState(profile.phone);
  const [preview, setPreview] = useState<string | undefined>(profile.avatar as string | undefined);
  const [asset, setAsset] = useState<PictureAsset | null>(null);
  const [crop, setCrop] = useState<AvatarCrop>(profile.avatarCrop ?? { scale: 1, translateX: 0, translateY: 0 });
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removed, setRemoved] = useState(false);
  // Where the drag started, so the picture follows the finger exactly.
  const [dragStart, setDragStart] = useState<{
    x: number;
    y: number;
    crop: AvatarCrop;
  } | null>(null);
  const [syncedProfile, setSyncedProfile] = useState({
    name: profile.name,
    email: profile.email,
    phone: profile.phone,
  });

  if (!ready) return null;

  // The profile row can arrive just after this screen mounts during session
  // restoration. Align the fields when the authenticated identity changes.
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

  const clamp = (next: AvatarCrop): AvatarCrop => {
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next.scale));
    const limit = ((scale - 1) * VIEW) / 2;
    return {
      scale,
      translateX: Math.min(limit, Math.max(-limit, next.translateX)),
      translateY: Math.min(limit, Math.max(-limit, next.translateY)),
    };
  };

  const pick = async (source: 'library' | 'camera') => {
    try {
      if (Platform.OS !== 'web') {
        const permission =
          source === 'camera'
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          showToast(
            source === 'camera'
              ? 'Camera access is needed to take a new picture'
              : 'Photo access is needed to choose a picture',
          );
          return;
        }
      }

      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              quality: 0.85,
              allowsEditing: false,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              quality: 0.85,
              allowsEditing: false,
            });

      if (result.canceled || !result.assets[0]) return;

      const picked = result.assets[0];
      const nextAsset: PictureAsset = {
        uri: picked.uri,
        mimeType: picked.mimeType ?? null,
        fileSize: picked.fileSize ?? null,
        width: picked.width,
        height: picked.height,
        fileName: picked.fileName ?? null,
      };
      setAsset(nextAsset);
      setPreview(picked.uri);
      setCrop({ scale: 1, translateX: 0, translateY: 0 });
      haptic();
    } catch {
      showToast('Could not open the picker in this preview');
    }
  };

  const remove = () => {
    setRemoved(true);
    setAsset(null);
    setPreview(undefined);
    setCrop({ scale: 1, translateX: 0, translateY: 0 });
    haptic('medium');
    showToast('Picture removed — save to confirm');
  };

  const save = async () => {
    if (!name.trim()) {
      showToast('Add the name you want shown on your reviews');
      return;
    }
    setSaving(true);
    try {
      const pictureOwner = authUserId ?? profile.email;
      let avatar = profile.avatar;
      let avatarCrop: AvatarCrop | undefined = crop;

      if (removed) {
        setUploading(true);
        await removePicture(pictureOwner);
        setUploading(false);
        avatar = undefined;
        avatarCrop = undefined;
      } else if (asset) {
        setUploading(true);
        const result = await storePicture(pictureOwner, asset, crop);
        setUploading(false);
        if (!result.ok || !result.picture) {
          showToast(result.error ?? 'The upload failed. Please try again.');
          setSaving(false);
          return;
        }
        avatar = result.picture.uri;
        avatarCrop = result.picture.crop;
      }

      const result = await updateProfile({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        avatar,
        avatarCrop,
      });

      if (!result.ok) {
        showToast(result.message ?? 'Could not save your profile');
        return;
      }

      haptic('success');
      showToast(
        result.requiresEmailConfirmation
          ? result.message ?? 'Check your inbox to confirm your new email'
          : 'Profile updated',
        'success',
      );
      // The editor can be opened directly, so there may be no history to pop.
      if (router.canGoBack()) router.back();
      else router.replace('/profile');
    } finally {
      setSaving(false);
      setUploading(false);
    }
  };

  const hasPicture = Boolean(preview);

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton
          icon="arrow-back"
          size={40}
          variant="glass"
          accessibilityLabel="Go back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">Edit profile</AppText>
          <AppText style={styles.headerHint}>SYNCED TO YOUR ACCOUNT</AppText>
        </View>
        <IconButton
          icon="person-outline"
          size={40}
          variant="glass"
          accessibilityLabel="Profile details"
          onPress={() => showToast('Your picture follows you across the app')}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: 128 + insets.bottom }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR PICTURE</AppText>
          <SerifText size={32} lineHeight={35}>
            Put a face to{'\n'}
            <SerifText size={32} italic color={colors.accent}>
              the name.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Choose a picture, drag to position it and zoom to crop. It follows you across the app
            straight away.
          </AppText>
        </View>

        <View style={styles.cropWrap}>
          <View
            style={styles.cropFrame}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderGrant={(event) =>
              setDragStart({
                x: event.nativeEvent.pageX,
                y: event.nativeEvent.pageY,
                crop,
              })
            }
            onResponderMove={(event) => {
              if (!dragStart) return;
              const dx = event.nativeEvent.pageX - dragStart.x;
              const dy = event.nativeEvent.pageY - dragStart.y;
              setCrop(
                clamp({
                  scale: dragStart.crop.scale,
                  translateX: dragStart.crop.translateX + dx,
                  translateY: dragStart.crop.translateY + dy,
                }),
              );
            }}
            onResponderRelease={() => setDragStart(null)}
            onResponderTerminate={() => setDragStart(null)}>
            {hasPicture ? (
              <Image
                source={preview}
                style={[
                  styles.cropImage,
                  {
                    transform: [
                      { translateX: crop.translateX },
                      { translateY: crop.translateY },
                      { scale: crop.scale },
                    ],
                  },
                ]}
                contentFit="cover"
                transition={120}
              />
            ) : (
              <View style={styles.cropEmpty}>
                <View style={styles.cropEmptyIcon}>
                  <Ionicons name="person" size={30} color={colors.textMuted} />
                </View>
                <AppText style={styles.cropEmptyText}>
                  No picture yet. Your initials are shown until you add one.
                </AppText>
              </View>
            )}
            {uploading ? (
              <View style={styles.cropBusy}>
                <ActivityIndicator size="large" color={colors.white} />
                <AppText style={styles.cropBusyText}>Uploading…</AppText>
              </View>
            ) : null}
          </View>

          {hasPicture ? (
            <View style={styles.zoomRow}>
              <IconButton
                icon="remove"
                size={36}
                iconSize={16}
                variant="dark"
                accessibilityLabel="Zoom out"
                onPress={() => setCrop(clamp({ ...crop, scale: crop.scale - 0.15 }))}
              />
              <View style={styles.zoomTrack}>
                <View style={[styles.zoomFill, { width: `${((crop.scale - MIN_SCALE) / (MAX_SCALE - MIN_SCALE)) * 100}%` }]} />
              </View>
              <IconButton
                icon="add"
                size={36}
                iconSize={16}
                variant="dark"
                accessibilityLabel="Zoom in"
                onPress={() => setCrop(clamp({ ...crop, scale: crop.scale + 0.15 }))}
              />
            </View>
          ) : null}

          <View style={styles.pickerRow}>
            <Button
              label="Gallery"
              icon="images-outline"
              size="sm"
              variant="secondary"
              onPress={() => pick('library')}
              style={styles.pickerButton}
            />
            {Platform.OS !== 'web' ? (
              <Button
                label="Camera"
                icon="camera-outline"
                size="sm"
                variant="secondary"
                onPress={() => pick('camera')}
                style={styles.pickerButton}
              />
            ) : null}
            {hasPicture ? (
              <Button
                label="Remove"
                icon="trash-outline"
                size="sm"
                variant="danger"
                onPress={remove}
                style={styles.pickerButton}
              />
            ) : null}
          </View>

          {hasPicture ? (
            <AppText style={styles.cropHint}>
              Drag the picture to reposition it, then zoom to crop. The change is previewed live.
            </AppText>
          ) : null}
        </View>

        <View style={styles.block}>
          <AppText style={styles.blockLabel}>DETAILS</AppText>
          <View style={styles.card}>
            <FormField
              label="Name"
              value={name}
              onChangeText={setName}
              placeholder="Your name"
              maxLength={48}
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
          </View>
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Name, email and phone sync with your RADIUS account. Pictures are validated for type and
            size, then stored against this account on this device until Supabase Storage is connected.
          </AppText>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <Button
          label="Save profile"
          icon="checkmark"
          fullWidth
          loading={saving || uploading}
          disabled={saving || uploading}
          onPress={save}
        />
      </View>
    </KeyboardAvoidingView>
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
    letterSpacing: 0.9,
    color: colors.accentHot,
  },
  content: {
    paddingTop: 12,
  },
  hero: {
    paddingHorizontal: spacing.lg,
    gap: 6,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.6,
    color: colors.accentHot,
  },
  lede: {
    marginTop: 6,
    maxWidth: 360,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17.5,
    color: colors.textSecondary,
  },
  cropWrap: {
    alignItems: 'center',
    marginTop: 22,
    gap: 14,
  },
  cropFrame: {
    width: VIEW,
    height: VIEW,
    borderRadius: VIEW / 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  cropImage: {
    width: '100%',
    height: '100%',
  },
  cropEmpty: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 26,
  },
  cropEmptyIcon: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  cropEmptyText: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
    textAlign: 'center',
    color: colors.textMuted,
  },
  cropBusy: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: 'rgba(8,8,8,0.72)',
  },
  cropBusyText: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.text,
  },
  zoomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: VIEW,
  },
  zoomTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
  },
  zoomFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  pickerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  pickerButton: {
    minWidth: 104,
  },
  cropHint: {
    maxWidth: 300,
    textAlign: 'center',
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  block: {
    marginTop: 28,
    gap: 9,
  },
  blockLabel: {
    marginHorizontal: spacing.lg,
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.4,
    color: colors.textMuted,
  },
  card: {
    marginHorizontal: spacing.lg,
    gap: 12,
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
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
