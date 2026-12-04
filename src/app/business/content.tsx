import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/lib/AppContext';
import {
  fetchManagedPosts,
  publishBusinessPost,
  type BusinessPostKind,
  type ManagedPost,
} from '@/lib/postApi';
import { useMyBusinesses } from '@/lib/useBusinesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';

interface PickedMedia {
  uri: string;
  kind: BusinessPostKind;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  fileSize: number | null;
  mimeType: string | null;
}

const STATUS_COPY: Record<string, string> = {
  draft: 'DRAFT',
  pending: 'IN REVIEW',
  approved: 'LIVE',
  rejected: 'NOT APPROVED',
  removed: 'REMOVED',
};

export default function BusinessContentScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth('/business/content');
  const { haptic } = useApp();
  const { showToast } = useToast();
  const { status: businessStatus, businesses } = useMyBusinesses();
  // The dashboard passes the venue it is managing; fall back to the first live
  // listing so the screen still works from a deep link.
  const params = useLocalSearchParams<{ businessId?: string }>();
  const business =
    businesses.find((venue) => venue.id === params.businessId) ??
    businesses.find((venue) => venue.status === 'published') ??
    businesses[0] ??
    null;
  const businessId = business?.id;

  const [kind, setKind] = useState<BusinessPostKind>('video');
  const [media, setMedia] = useState<PickedMedia | null>(null);
  const [caption, setCaption] = useState('');
  const [tag, setTag] = useState('');
  const [publishing, setPublishing] = useState(false);
  // 0 → 1 while bytes are moving; null once the upload has finished.
  const [uploadFraction, setUploadFraction] = useState<number | null>(null);
  const cancelUploadRef = useRef<(() => void) | null>(null);
  const [posts, setPosts] = useState<ManagedPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [postsError, setPostsError] = useState<string | null>(null);

  useEffect(() => {
    if (!businessId) return;
    let alive = true;
    fetchManagedPosts(businessId)
      .then((rows) => {
        if (!alive) return;
        setPosts(rows);
        setPostsError(null);
      })
      .catch((loadError: unknown) => {
        if (alive) {
          setPostsError(
            loadError instanceof Error ? loadError.message : 'Could not load your content.',
          );
        }
      })
      .finally(() => {
        if (alive) setLoadingPosts(false);
      });
    return () => {
      alive = false;
    };
  }, [businessId]);

  const reloadPosts = useCallback(async () => {
    if (!businessId) return;
    setPosts(await fetchManagedPosts(businessId));
    setPostsError(null);
  }, [businessId]);

  const pick = useCallback(async () => {
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          showToast('Photo access is needed to choose your content');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: kind === 'video' ? ['videos'] : ['images'],
        allowsEditing: true,
        aspect: kind === 'video' ? [9, 16] : [4, 5],
        quality: 0.9,
        videoMaxDuration: 60,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      setMedia({
        uri: asset.uri,
        kind,
        durationMs: asset.duration ?? null,
        width: asset.width ?? null,
        height: asset.height ?? null,
        fileSize: asset.fileSize ?? null,
        mimeType: asset.mimeType ?? null,
      });
      haptic();
    } catch {
      showToast('Could not open your library in this preview');
    }
  }, [haptic, kind, showToast]);

  const cancelUpload = useCallback(() => {
    cancelUploadRef.current?.();
    haptic();
  }, [haptic]);

  const publish = useCallback(async () => {
    if (!businessId || !media) return;
    const text = caption.trim();
    if (text.length < 3) {
      showToast('Add a short caption so guests know what they are seeing');
      return;
    }
    setPublishing(true);
    setUploadFraction(0);
    try {
      await publishBusinessPost(
        {
          businessId,
          uri: media.uri,
          kind: media.kind,
          caption: text,
          tag: tag.trim() || null,
          durationMs: media.durationMs,
          width: media.width,
          height: media.height,
          fileSizeBytes: media.fileSize,
          mimeType: media.mimeType,
        },
        {
          onProgress: ({ fraction }) => setUploadFraction(fraction),
          registerCancel: (cancel) => {
            cancelUploadRef.current = cancel;
          },
        },
      );
      haptic('success');
      showToast('Submitted for review. It goes live once approved.', 'success');
      setMedia(null);
      setCaption('');
      setTag('');
      await reloadPosts();
    } catch (publishError) {
      showToast(
        publishError instanceof Error ? publishError.message : 'Could not publish this content',
      );
    } finally {
      cancelUploadRef.current = null;
      setUploadFraction(null);
      setPublishing(false);
    }
  }, [businessId, caption, haptic, media, reloadPosts, showToast, tag]);

  if (!ready) return null;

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
          onPress={() => router.back()}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">Content</AppText>
          <AppText style={styles.headerHint}>PHOTOS & REELS</AppText>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>CONTENT STUDIO</AppText>
          <SerifText size={32} lineHeight={35}>
            Show the room,{'\n'}
            <SerifText size={32} italic color={colors.accent}>
              sell the night.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Publish a photo or a vertical reel to your venue profile. Every submission is reviewed
            by RADIUS before it appears in the feed.
          </AppText>
        </View>

        {business ? (
          <View style={styles.venueRow}>
            <Ionicons name="storefront-outline" size={12} color={colors.accent} />
            <AppText style={styles.venueName} numberOfLines={1}>
              {business.name}
            </AppText>
            <AppText style={styles.venueHint}>PUBLISHING TO</AppText>
          </View>
        ) : null}

        {!business && businessStatus !== 'loading' ? (
          <EmptyState
            icon="storefront-outline"
            title="No venue yet"
            message="Create your venue profile before publishing content."
            actionLabel="List your venue"
            onAction={() => router.push('/business/register')}
          />
        ) : null}

        {business ? (
          <>
            <View style={styles.kindRow}>
              <Chip
                label="Reel"
                active={kind === 'video'}
                onPress={() => {
                  setKind('video');
                  setMedia(null);
                }}
              />
              <Chip
                label="Photo"
                active={kind === 'photo'}
                onPress={() => {
                  setKind('photo');
                  setMedia(null);
                }}
              />
              <AppText style={styles.kindHint}>
                {kind === 'video' ? 'Up to 60 seconds, vertical' : 'One photo, 4:5 crop'}
              </AppText>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={media ? 'Replace selected media' : 'Choose media to publish'}
              onPress={() => void pick()}
              style={styles.picker}>
              {media ? (
                media.kind === 'video' ? (
                  <VideoPreview uri={media.uri} />
                ) : (
                  <Image source={media.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
                )
              ) : (
                <View style={styles.pickerEmpty}>
                  <Ionicons
                    name={kind === 'video' ? 'videocam-outline' : 'image-outline'}
                    size={24}
                    color={colors.accent}
                  />
                  <AppText style={styles.pickerLabel}>
                    {kind === 'video' ? 'Choose a reel from your library' : 'Choose a photo'}
                  </AppText>
                </View>
              )}
              {media ? (
                <View style={styles.pickerBadge}>
                  <Ionicons name="pencil" size={11} color={colors.ink} />
                  <AppText style={styles.pickerBadgeText}>CHANGE</AppText>
                </View>
              ) : null}
            </Pressable>

            <FormField
              label="Caption"
              value={caption}
              onChangeText={setCaption}
              placeholder="What is happening in this reel?"
              multiline
              maxLength={2200}
            />
            <FormField
              label="Tag (optional)"
              value={tag}
              onChangeText={setTag}
              placeholder="e.g. New menu, Rooftop, Live jazz"
              maxLength={60}
            />

            <Button
              label="Submit for review"
              icon="cloud-upload-outline"
              fullWidth
              loading={publishing}
              disabled={publishing || !media}
              onPress={() => void publish()}
            />

            {publishing ? (
              <View style={styles.progressBlock}>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${Math.max(2, Math.round((uploadFraction ?? 0) * 100))}%` },
                    ]}
                  />
                </View>
                <View style={styles.progressMeta}>
                  <AppText style={styles.progressText}>
                    {uploadFraction === null
                      ? 'PREPARING'
                      : `UPLOADING ${Math.round(uploadFraction * 100)}%${
                          media?.fileSize
                            ? ` · ${((uploadFraction * media.fileSize) / 1048576).toFixed(1)} / ${(
                                media.fileSize / 1048576
                              ).toFixed(1)} MB`
                            : ''
                        }`}
                  </AppText>
                  <Pressable
                    onPress={cancelUpload}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel upload">
                    <AppText style={styles.cancelText}>CANCEL</AppText>
                  </Pressable>
                </View>
              </View>
            ) : null}

            <View style={styles.sectionHeader}>
              <AppText style={styles.sectionTitle}>Your content</AppText>
              <AppText style={styles.sectionHint}>
                {posts.length === 0 ? 'NOTHING YET' : `${posts.length} ITEMS`}
              </AppText>
            </View>

            {loadingPosts ? (
              <AppText style={styles.loadingText}>Loading your content…</AppText>
            ) : postsError ? (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
                <AppText style={styles.errorText}>{postsError}</AppText>
                <Button
                  label="Retry"
                  size="sm"
                  variant="secondary"
                  onPress={() => void reloadPosts()}
                />
              </View>
            ) : posts.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="images-outline" size={18} color={colors.textMuted} />
                <AppText style={styles.emptyText}>
                  Nothing published yet. Your first reel or photo will appear here with its review
                  status.
                </AppText>
              </View>
            ) : (
              <View style={styles.postList}>
                {posts.map((post) => (
                  <View key={post.id} style={styles.postCard}>
                    <View style={styles.postIcon}>
                      <Ionicons
                        name={post.kind === 'video' ? 'videocam-outline' : 'image-outline'}
                        size={15}
                        color={colors.accent}
                      />
                    </View>
                    <View style={styles.postCopy}>
                      <AppText style={styles.postCaption} numberOfLines={2}>
                        {post.caption || 'Untitled'}
                      </AppText>
                      <AppText style={styles.postMeta}>
                        {new Date(post.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.statusPill,
                        post.status === 'approved' && styles.statusLive,
                        post.status === 'rejected' && styles.statusDanger,
                      ]}>
                      <AppText style={styles.statusText}>
                        {STATUS_COPY[post.status] ?? post.status.toUpperCase()}
                      </AppText>
                    </View>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.noteRow}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.textMuted} />
              <AppText style={styles.noteText}>
                Reels are stored privately and published to the feed only after approval. You keep
                full control of what your venue shares.
              </AppText>
            </View>
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Mounted only for video selections so the player hook is never conditional. */
function VideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true;
    instance.muted = true;
    instance.play();
  });
  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
      surfaceType="textureView"
    />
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
  headerCopy: { alignItems: 'center', gap: 2 },
  headerHint: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.9,
    color: colors.accent,
  },
  headerSpacer: { width: 40 },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    gap: 13,
  },
  hero: { gap: 6 },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.6,
    color: colors.accent,
  },
  lede: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17.5,
    color: colors.textSecondary,
    maxWidth: 380,
  },
  venueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  venueName: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.text,
  },
  venueHint: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  kindRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  kindHint: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
  picker: {
    height: 230,
    borderRadius: radii.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  pickerEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pickerLabel: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  pickerBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  pickerBadgeText: {
    fontFamily: fonts.extrabold,
    fontSize: 7,
    letterSpacing: 0.7,
    color: colors.ink,
  },
  progressBlock: { gap: 6, marginTop: -2 },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  progressFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  progressMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressText: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  cancelText: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  sectionHeader: {    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
  },
  sectionTitle: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  sectionHint: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  loadingText: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textSecondary,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.dangerSoft,
    backgroundColor: colors.dangerSoft,
  },
  errorText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.danger,
  },
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  emptyText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
  postList: { gap: 8 },
  postCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  postIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postCopy: { flex: 1, gap: 2 },
  postCaption: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  postMeta: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  statusPill: {
    borderRadius: radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 4,
    backgroundColor: colors.surfaceRaised,
  },
  statusLive: { backgroundColor: colors.accentFaint },
  statusDanger: { backgroundColor: colors.dangerSoft },
  statusText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.6,
    color: colors.textSecondary,
  },
  noteRow: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  noteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
});
