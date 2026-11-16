import { Ionicons } from '@expo/vector-icons';
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useToast } from '@/components/ui/Toast';
import { Wordmark } from '@/components/ui/Wordmark';
import { getBusiness } from '@/data/businesses';
import { POSTS } from '@/data/posts';
import { POST_COMMENTS } from '@/data/reviews';
import { useApp } from '@/lib/AppContext';
import { formatCost } from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';
import type { Post } from '@/types';

const DEMO_LABEL = 'Sample reel · demonstration only';

export default function FeedScreen() {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { profile, isPostLiked, isPostSaved, togglePostLike, togglePostSave, haptic } = useApp();
  const { showToast } = useToast();
  const [mode, setMode] = useState<'foryou' | 'following'>('foryou');
  const [activeIndex, setActiveIndex] = useState(0);
  const [commentsFor, setCommentsFor] = useState<Post | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [extraComments, setExtraComments] = useState<Record<string, { id: string; name: string; text: string }[]>>({});

  const posts = useMemo(
    () =>
      mode === 'foryou'
        ? POSTS
        : POSTS.filter((post) => post.authorType === 'customer'),
    [mode],
  );

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
      if (viewableItems[0]?.index != null) setActiveIndex(viewableItems[0].index);
    },
    [],
  );

  const [viewabilityConfig] = useState({ itemVisiblePercentThreshold: 62 });

  const sharePost = async (post: Post) => {
    try {
      await Share.share({
        message: `${post.authorName} on RADIUS: “${post.caption}”\n\nSample content from a demonstration app.`,
      });
    } catch {
      showToast('Could not open the share sheet');
    }
  };

  const submitComment = () => {
    if (!commentsFor || !commentDraft.trim()) return;
    const next = {
      id: `local-${Date.now()}`,
      name: profile.name,
      text: commentDraft.trim(),
    };
    setExtraComments((current) => ({
      ...current,
      [commentsFor.id]: [...(current[commentsFor.id] ?? []), next],
    }));
    setCommentDraft('');
    haptic();
    showToast('Comment added to this demo', 'success');
  };

  return (
    <View style={styles.root}>
      <FlatList
        key={mode}
        data={posts}
        keyExtractor={(item) => item.id}
        pagingEnabled
        showsVerticalScrollIndicator={false}
        decelerationRate="fast"
        getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        onMomentumScrollEnd={(event) => {
          const next = Math.round(event.nativeEvent.contentOffset.y / height);
          setActiveIndex(next);
        }}
        renderItem={({ item, index }) => (
          <FeedItem
            post={item}
            height={height}
            active={index === activeIndex}
            liked={isPostLiked(item.id)}
            saved={isPostSaved(item.id)}
            likeCount={item.likes + (isPostLiked(item.id) ? 1 : 0)}
            topInset={insets.top}
            onLike={() => {
              togglePostLike(item.id);
              haptic();
            }}
            onSave={() => {
              togglePostSave(item.id);
              haptic();
              showToast(isPostSaved(item.id) ? 'Removed from saved' : 'Saved for later');
            }}
            onComments={() => setCommentsFor(item)}
            onShare={() => sharePost(item)}
            onOpenBusiness={() =>
              router.push({ pathname: '/business/[id]', params: { id: item.businessId } })
            }
            onBook={() =>
              router.push({ pathname: '/book/[id]', params: { id: item.businessId } })
            }
          />
        )}
        ListEmptyComponent={
          <View style={[styles.emptyWrap, { paddingTop: insets.top + 120 }]}>
            <EmptyState
              icon="videocam-outline"
              title="No reviews here yet"
              message="Follow a few more places and customer video reviews will gather here."
              actionLabel="Back to For You"
              onAction={() => setMode('foryou')}
            />
          </View>
        }
      />

      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 4 }]}>
        <Wordmark size="sm" />
        <View style={styles.segment}>
          {(
            [
              ['foryou', 'For you'],
              ['following', 'Reviews'],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === key }}
              onPress={() => {
                setMode(key);
                setActiveIndex(0);
                haptic();
              }}>
              <AppText style={[styles.segmentText, mode === key && styles.segmentTextActive]}>
                {label}
              </AppText>
              {mode === key ? <View style={styles.segmentLine} /> : null}
            </Pressable>
          ))}
        </View>
        <View style={styles.demoPill}>
          <View style={styles.demoDot} />
          <AppText style={styles.demoText}>DEMO</AppText>
        </View>
      </View>

      <BottomSheet
        visible={Boolean(commentsFor)}
        onClose={() => setCommentsFor(null)}
        title={`${commentsFor?.comments ?? 0} comments`}
        subtitle={commentsFor ? `On ${commentsFor.authorName}'s post` : undefined}>
        <View style={styles.commentList}>
          <AppText style={styles.commentNote}>
            {DEMO_LABEL}. Comments stay on this device.
          </AppText>
          {(commentsFor
            ? [...POST_COMMENTS, ...(extraComments[commentsFor.id] ?? []).map((comment) => ({
                id: comment.id,
                authorName: comment.name,
                authorAvatar: undefined,
                text: comment.text,
                dateLabel: 'Just now',
              }))]
            : []
          ).map((comment) => (
            <View key={comment.id} style={styles.commentRow}>
              <View style={styles.commentAvatar}>
                <AppText style={styles.commentInitial}>{comment.authorName.charAt(0)}</AppText>
              </View>
              <View style={styles.commentCopy}>
                <View style={styles.commentMeta}>
                  <AppText style={styles.commentName}>{comment.authorName}</AppText>
                  <AppText style={styles.commentDate}>{comment.dateLabel}</AppText>
                </View>
                <AppText style={styles.commentText}>{comment.text}</AppText>
              </View>
            </View>
          ))}
        </View>
        <View style={styles.commentComposer}>
          <TextInput
            value={commentDraft}
            onChangeText={setCommentDraft}
            placeholder="Add a comment…"
            placeholderTextColor={colors.textMuted}
            style={styles.commentInput}
            selectionColor={colors.accent}
            onSubmitEditing={submitComment}
            returnKeyType="send"
          />
          <ScalePressable
            onPress={submitComment}
            style={[styles.sendButton, !commentDraft.trim() && styles.sendButtonDisabled]}
            accessibilityRole="button"
            accessibilityLabel="Post comment">
            <Ionicons name="arrow-up" size={17} color={colors.white} />
          </ScalePressable>
        </View>
      </BottomSheet>
    </View>
  );
}

function FeedItem({
  post,
  height,
  active,
  liked,
  saved,
  likeCount,
  topInset,
  onLike,
  onSave,
  onComments,
  onShare,
  onOpenBusiness,
  onBook,
}: {
  post: Post;
  height: number;
  active: boolean;
  liked: boolean;
  saved: boolean;
  likeCount: number;
  topInset: number;
  onLike: () => void;
  onSave: () => void;
  onComments: () => void;
  onShare: () => void;
  onOpenBusiness: () => void;
  onBook: () => void;
}) {
  const business = getBusiness(post.businessId);
  const player = useVideoPlayer(post.video ?? null, (instance) => {
    instance.loop = true;
    instance.muted = true;
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const [touchedPaused, setTouchedPaused] = useState(false);

  const togglePlayback = () => {
    if (!post.video || !active) return;
    if (player.playing) {
      player.pause();
      setTouchedPaused(true);
    } else {
      player.play();
      setTouchedPaused(false);
    }
  };

  // Keep only the visible reel playing.
  useEffect(() => {
    if (!post.video) return;
    if (!active) {
      player.pause();
      return;
    }
    if (touchedPaused) player.pause();
    else player.play();
  }, [active, post.video, player, touchedPaused]);

  const bottomInset = Math.max(118, 112);

  return (
    <View style={[styles.item, { height }]}>
      <Image source={post.media} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
      {post.video && active ? (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
          allowsPictureInPicture={false}
        />
      ) : null}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={togglePlayback}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? 'Pause reel' : 'Play reel'}
      />
      <LinearGradient
        colors={['rgba(3,4,4,0.62)', 'rgba(3,4,4,0.05)', 'rgba(3,4,4,0.36)', 'rgba(3,4,4,0.95)']}
        locations={[0, 0.3, 0.62, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {post.kind === 'video' ? (
        <View style={[styles.reelBadge, { top: topInset + 66 }]} pointerEvents="none">
          <Ionicons name="videocam" size={10} color={colors.accent} />
          <AppText style={styles.reelBadgeText}>SAMPLE REEL</AppText>
        </View>
      ) : null}

      {post.kind === 'video' && touchedPaused ? (
        <View style={styles.pauseIndicator} pointerEvents="none">
          <Ionicons name="play" size={30} color={colors.text} />
        </View>
      ) : null}

      <View style={[styles.bottom, { paddingBottom: bottomInset + 18 }]}>
        <View style={styles.businessRow}>
          <ScalePressable onPress={onOpenBusiness} style={styles.businessPill} scaleTo={0.97}>
            <Image source={business?.cover ?? post.authorAvatar} style={styles.businessAvatar} contentFit="cover" />
            <View style={styles.businessPillCopy}>
              <AppText style={styles.businessName} numberOfLines={1}>
                {business?.name ?? post.authorName}
              </AppText>
              <AppText style={styles.businessMeta} numberOfLines={1}>
                {business ? `${business.neighborhood} · ${business.cuisine}` : 'RADIUS'}
              </AppText>
            </View>
            <Ionicons name="chevron-forward" size={13} color={colors.textSecondary} />
          </ScalePressable>
          {post.verifiedVisit ? (
            <View style={styles.verifiedPill}>
              <Ionicons name="checkmark-circle" size={11} color={colors.accent} />
              <AppText style={styles.verifiedText}>VERIFIED VISIT</AppText>
            </View>
          ) : null}
        </View>

        <View style={styles.authorRow}>
          {post.authorType === 'customer' ? (
            <Image source={post.authorAvatar} style={styles.authorAvatar} contentFit="cover" />
          ) : null}
          <AppText style={styles.authorLine} numberOfLines={1}>
            <AppText style={styles.authorName}>{post.authorName}</AppText>
            {post.authorType === 'customer' ? ' · customer review' : ' · from the venue'}
          </AppText>
        </View>

        <AppText style={styles.caption} numberOfLines={3}>
          {post.caption}
        </AppText>

        <View style={styles.tagRow}>
          <View style={styles.tagPill}>
            <Ionicons name="pricetag-outline" size={10} color={colors.accent} />
            <AppText style={styles.tagText}>{post.tag ?? 'Discovery'}</AppText>
          </View>
          {business ? (
            <AppText style={styles.costText}>{formatCost(business.costForTwo)} for two</AppText>
          ) : null}
        </View>

        <View style={styles.ctaRow}>
          <ScalePressable onPress={onOpenBusiness} style={styles.secondaryCta} scaleTo={0.97}>
            <Ionicons name="storefront-outline" size={14} color={colors.text} />
            <AppText style={styles.secondaryCtaText}>View place</AppText>
          </ScalePressable>
          <ScalePressable onPress={onBook} style={styles.primaryCta} scaleTo={0.97}>
            <AppText style={styles.primaryCtaText}>Book a table</AppText>
            <Ionicons name="arrow-forward" size={14} color={colors.white} />
          </ScalePressable>
        </View>

        <View style={styles.musicRow}>
          <Ionicons name="musical-notes" size={11} color={colors.textMuted} />
          <AppText style={styles.musicText} numberOfLines={1}>
            {post.music ?? 'Original audio'}
          </AppText>
          <View style={styles.musicDot} />
          <AppText style={styles.musicText}>{post.createdAt}</AppText>
        </View>
      </View>

      <View style={[styles.actions, { bottom: bottomInset + 28 }]}>
        <ActionButton
          icon={liked ? 'heart' : 'heart-outline'}
          color={liked ? colors.accent : colors.text}
          label={likeCount > 999 ? `${(likeCount / 1000).toFixed(1)}k` : `${likeCount}`}
          onPress={onLike}
          accessibilityLabel={liked ? 'Unlike post' : 'Like post'}
        />
        <ActionButton
          icon="chatbubble-outline"
          label={`${post.comments}`}
          onPress={onComments}
          accessibilityLabel="Open comments"
        />
        <ActionButton
          icon={saved ? 'bookmark' : 'bookmark-outline'}
          color={saved ? colors.accent : colors.text}
          label="Save"
          onPress={onSave}
          accessibilityLabel={saved ? 'Remove saved post' : 'Save post'}
        />
        <ActionButton icon="share-outline" label="Share" onPress={onShare} accessibilityLabel="Share post" />
      </View>
    </View>
  );
}

function ActionButton({
  icon,
  label,
  color = colors.text,
  onPress,
  accessibilityLabel,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  color?: string;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && { opacity: 0.7 }]}>
      <View style={styles.actionCircle}>
        <Ionicons name={icon} size={21} color={color} />
      </View>
      <AppText style={styles.actionLabel}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.backgroundDeep,
  },
  header: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    top: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  segment: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'center',
  },
  segmentText: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: 'rgba(255,255,255,0.58)',
  },
  segmentTextActive: {
    color: colors.text,
    fontFamily: fonts.bold,
  },
  segmentLine: {
    height: 1.5,
    borderRadius: 1,
    backgroundColor: colors.accent,
    marginTop: 3,
  },
  demoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: 'rgba(8,8,8,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  demoDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  demoText: {
    fontFamily: fonts.extrabold,
    fontSize: 7,
    letterSpacing: 1,
    color: colors.text,
  },
  item: {
    width: '100%',
    backgroundColor: colors.backgroundDeep,
    overflow: 'hidden',
  },
  reelBadge: {
    position: 'absolute',
    left: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: 'rgba(8,8,8,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  reelBadgeText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.textSecondary,
  },
  pauseIndicator: {
    position: 'absolute',
    alignSelf: 'center',
    top: '42%',
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: 'rgba(8,8,8,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 3,
  },
  bottom: {
    position: 'absolute',
    left: spacing.lg,
    right: 74,
    bottom: 0,
  },
  businessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  businessPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 5,
    paddingRight: 9,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(9,7,7,0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    flexShrink: 1,
  },
  businessAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  businessPillCopy: {
    gap: 1,
    flexShrink: 1,
  },
  businessName: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.text,
  },
  businessMeta: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    color: colors.textSecondary,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  verifiedText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 7,
  },
  authorAvatar: {
    width: 19,
    height: 19,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  authorLine: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    color: colors.textSecondary,
    flexShrink: 1,
  },
  authorName: {
    fontFamily: fonts.bold,
    color: colors.text,
  },
  caption: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18.5,
    color: 'rgba(255,255,255,0.9)',
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: 'rgba(208,0,50,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.2)',
  },
  tagText: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    color: colors.accent,
  },
  costText: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  ctaRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  secondaryCta: {
    height: 38,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(8,8,8,0.28)',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  secondaryCtaText: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    color: colors.text,
  },
  primaryCta: {
    height: 38,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  primaryCtaText: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    color: colors.white,
  },
  musicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 13,
  },
  musicText: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  musicDot: {
    width: 2.5,
    height: 2.5,
    borderRadius: 1.5,
    backgroundColor: colors.textMuted,
  },
  actions: {
    position: 'absolute',
    right: 13,
    alignItems: 'center',
    gap: 17,
  },
  action: {
    alignItems: 'center',
    gap: 4,
  },
  actionCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(9,7,7,0.34)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
  },
  actionLabel: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    color: colors.textSecondary,
  },
  emptyWrap: {
    height: '100%',
    justifyContent: 'center',
  },
  commentList: {
    gap: 16,
    maxHeight: 360,
  },
  commentNote: {
    fontFamily: fonts.regular,
    fontSize: 10,
    color: colors.textMuted,
    marginBottom: 2,
  },
  commentRow: {
    flexDirection: 'row',
    gap: 10,
  },
  commentAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  commentInitial: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  commentCopy: {
    flex: 1,
    gap: 2,
  },
  commentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  commentName: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.text,
  },
  commentDate: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  commentText: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  commentComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  commentInput: {
    flex: 1,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    fontFamily: fonts.medium,
    fontSize: 12,
    color: colors.text,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.35,
  },
});
