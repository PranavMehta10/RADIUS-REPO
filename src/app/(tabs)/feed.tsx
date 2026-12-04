import { Ionicons } from '@expo/vector-icons';
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useToast } from '@/components/ui/Toast';
import { Wordmark } from '@/components/ui/Wordmark';
import { useFeed, type FeedEntry } from '@/lib/useFeed';
import { useApp } from '@/lib/AppContext';
import {
  addPostComment,
  deletePostComment,
  fetchPostComments,
  type PostComment,
} from '@/lib/reelsApi';
import { formatCost } from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';
import type { Place } from '@/types';

/** A Feed entry flattened into everything the Reels stage needs to draw it. */
type Reel = FeedEntry['post'] & {
  businessName: string;
  businessNeighborhood: string;
  businessCuisine: string;
  businessCostForTwo: number | null;
  businessCoverPath?: FeedEntry['business']['cover'];
  likeCount: number;
  commentCount: number;
};

/**
 * The reel wheel.
 *
 * Each reel is a flat card on the outside of a vertical cylinder that turns
 * around the middle of the stage. The card at the front faces the camera square
 * on; the cards either side are hinged away from it, so their outer edge
 * recedes and each face is projected as a trapezoid. That is a real 3D
 * projection — `perspective` plus `rotateY`, handed to the same matrix pipeline
 * the rest of React Native uses — not a horizontal squeeze, so the video inside
 * a card turns with the card.
 *
 * The resting layout and the animation come from that one geometry: a side card
 * at rest is the same card at SIDE_ANGLE, which is why it is visible as an
 * angled peek beside the front reel instead of having been pushed off-stage.
 */
/** Front reel width, as a fraction of the stage. */
const CARD_RATIO = 0.82;
/** How far a side reel turns away from the viewer, in degrees. */
const SIDE_ANGLE = 34;
/** Camera distance in dp. Smaller = deeper perspective. */
const PERSPECTIVE = 900;
/** A side reel tucks this far under the front one, so faces never split. */
const CARD_TUCK = 14;
/** Side reels sit this much smaller, so depth reads even at rest. */
const SIDE_SCALE = 0.96;
/** Cards further than this many positions round the turn are gone. */
const FADE_END = 1.55;

export default function FeedScreen() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { postId: focusPostId } = useLocalSearchParams<{ postId?: string }>();

  const [mode, setMode] = useState<'foryou' | 'reviews'>('foryou');
  const [activeIndex, setActiveIndex] = useState(0);
  const [likeDeltas, setLikeDeltas] = useState<Record<string, number>>({});
  const [commentDeltas, setCommentDeltas] = useState<Record<string, number>>({});

  const [commentsFor, setCommentsFor] = useState<{ id: string; authorName: string } | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentsStatus, setCommentsStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    'idle',
  );
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);

  const {
    location,
    profile,
    isAuthenticated,
    isPostLiked,
    isPostSaved,
    togglePostLike,
    togglePostSave,
    haptic,
    authUserId,
  } = useApp();

  // The Feed follows the area chosen in Location Surfing, so a city selection
  // shows every reel in that city and a sector shows just its own. Pinning it
  // to the current area meant a sector with a single reel had nothing to
  // swipe to.
  const { status, entries, error, hasMore, loadingMore, loadMore, retry } = useFeed(
    location as Place,
    mode,
  );

  const posts = useMemo<Reel[]>(() => {
    return entries.map((entry) => ({
      ...entry.business,
      ...entry.post,
      businessCoverPath: entry.business.cover,
      businessName: entry.business.name,
      businessNeighborhood: entry.business.neighborhood,
      businessCuisine: entry.business.cuisine,
      businessCostForTwo: entry.business.costForTwo,
      likeCount: entry.post.likes,
      commentCount: entry.post.comments,
    }));
  }, [entries]);

  const total = posts.length;
  const lastIndex = Math.max(total - 1, 0);

  // One set of numbers drives both the resting layout and the turn: a card is
  // `cardWidth` wide and a side card sits `sideShift` from the centre, which is
  // where its turned-away face lands flush under the front card's edge.
  const cardWidth = width * CARD_RATIO;
  const sideShift =
    cardWidth / 2 - CARD_TUCK + (cardWidth / 2) * Math.cos((SIDE_ANGLE * Math.PI) / 180);

  // `progress` is the pager position: 0 = first reel, 1 = second reel, …
  // Dragging the finger to the RIGHT increases it, which is the deliberate
  // LEFT→RIGHT = NEXT mapping this screen uses.
  const progress = useSharedValue(0);
  const startProgress = useSharedValue(0);

  const commitIndex = useCallback((next: number) => {
    setActiveIndex(next);
  }, []);

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(total > 1)
        // A horizontal drag claims the gesture; a tap never does, so the
        // video, the rail buttons and the venue pill stay pressable.
        .activeOffsetX([-12, 12])
        .failOffsetY([-30, 30])
        .onBegin(() => {
          cancelAnimation(progress);
          startProgress.set(progress.get());
        })
        .onUpdate((event) => {
          const next = startProgress.get() + event.translationX / width;
          progress.set(Math.min(lastIndex, Math.max(0, next)));
        })
        .onEnd((event) => {
          // Momentum: a quick flick carries the wheel one face further than
          // the finger travelled, so a flick is enough to change reel.
          const coasting = (event.velocityX / width) * 0.16;
          const settled = Math.round(progress.get() + coasting);

          // A slow, short drag is not a swipe: settle back on the face it
          // started from instead of creeping to the next one.
          const deliberate =
            Math.abs(event.translationX) > width * 0.12 || Math.abs(event.velocityX) > 520;
          const target = deliberate ? settled : Math.round(startProgress.get());

          // Exactly one face per deliberate swipe, never past either end.
          const clamped = Math.min(lastIndex, Math.max(0, target));
          progress.set(
            withSpring(clamped, {
              damping: 24,
              stiffness: 210,
              mass: 0.9,
              overshootClamping: true,
            }),
          );

          if (clamped !== Math.round(startProgress.get())) runOnJS(commitIndex)(clamped);
        })
        // If the pan is cancelled (a mostly vertical drag, an interrupted
        // gesture) onEnd never runs, so settle the wheel back on its face.
        .onFinalize((_event, success) => {
          if (success) return;
          progress.set(
            withSpring(Math.round(progress.get()), {
              damping: 24,
              stiffness: 210,
              mass: 0.9,
              overshootClamping: true,
            }),
          );
        }),
    [commitIndex, lastIndex, progress, startProgress, total, width],
  );

  const changeMode = useCallback(
    (next: 'foryou' | 'reviews') => {
      if (next === mode) return;
      // Start the new segment at its first reel.
      progress.set(0);
      setActiveIndex(0);
      setMode(next);
      haptic();
    },
    [haptic, mode, progress],
  );

  // Opening a saved reel from Profile → Saved jumps straight to it.
  useEffect(() => {
    if (!focusPostId || posts.length === 0) return;
    const index = posts.findIndex((post) => post.id === focusPostId);
    if (index < 0) return;
    // Applied on the next frame so the jump never happens inside the effect
    // body (React's set-state-in-effect rule) while still landing immediately.
    const frame = requestAnimationFrame(() => {
      progress.set(index);
      setActiveIndex(index);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusPostId, posts, progress]);

  // Prefetch the next page well before the last reel.
  useEffect(() => {
    if (hasMore && !loadingMore && total > 0 && activeIndex >= total - 3) loadMore();
  }, [activeIndex, hasMore, loadMore, loadingMore, total]);

  // ---------------------------------------------------------------- comments
  const loadComments = useCallback(
    async (reelId: string) => {
      setCommentsStatus('loading');
      setCommentsError(null);
      try {
        const rows = await fetchPostComments(reelId);
        setComments(rows);
        setCommentsStatus('ready');
      } catch (loadError) {
        setComments([]);
        setCommentsError(
          loadError instanceof Error ? loadError.message : 'Could not load comments.',
        );
        setCommentsStatus('error');
      }
    },
    [],
  );

  const openComments = useCallback(
    (reel: { id: string; authorName: string }) => {
      setCommentsFor({ id: reel.id, authorName: reel.authorName });
      setComments([]);
      setDraft('');
      haptic();
      loadComments(reel.id);
    },
    [haptic, loadComments],
  );

  const closeComments = useCallback(() => {
    setCommentsFor(null);
    setCommentsStatus('idle');
    setCommentsError(null);
  }, []);

  const submitComment = useCallback(async () => {
    const text = draft.trim();
    if (!commentsFor || !text || posting) return;
    if (!isAuthenticated) {
      showToast('Sign in to join the conversation');
      return;
    }

    setPosting(true);
    try {
      const created = await addPostComment(commentsFor.id, text, profile.name);
      setComments((current) => [...current, created]);
      setCommentDeltas((current) => ({
        ...current,
        [commentsFor.id]: (current[commentsFor.id] ?? 0) + 1,
      }));
      setDraft('');
      setCommentsStatus('ready');
      haptic();
      showToast('Comment added', 'success');
    } catch (postError) {
      showToast(postError instanceof Error ? postError.message : 'Could not post your comment');
    } finally {
      setPosting(false);
    }
  }, [commentsFor, draft, haptic, isAuthenticated, posting, profile.name, showToast]);

  const removeComment = useCallback(
    async (comment: PostComment) => {
      try {
        await deletePostComment(comment.id);
        setComments((current) => current.filter((row) => row.id !== comment.id));
        setCommentDeltas((current) => ({
          ...current,
          [comment.postId]: (current[comment.postId] ?? 0) - 1,
        }));
        haptic();
        showToast('Comment deleted');
      } catch (deleteError) {
        showToast(
          deleteError instanceof Error ? deleteError.message : 'Could not delete that comment',
        );
      }
    },
    [haptic, showToast],
  );

  // ------------------------------------------------------------- interactions
  const handleLike = useCallback(
    (id: string) => {
      const wasLiked = isPostLiked(id);
      setLikeDeltas((current) => ({
        ...current,
        [id]: (current[id] ?? 0) + (wasLiked ? -1 : 1),
      }));
      haptic();
      Promise.resolve(togglePostLike(id)).catch(() => {
        setLikeDeltas((current) => ({
          ...current,
          [id]: (current[id] ?? 0) + (wasLiked ? 1 : -1),
        }));
        showToast('Could not update your like');
      });
    },
    [haptic, isPostLiked, showToast, togglePostLike],
  );

  const handleSave = useCallback(
    (id: string) => {
      const wasSaved = isPostSaved(id);
      haptic();
      Promise.resolve(togglePostSave(id))
        .then(() => showToast(wasSaved ? 'Removed from saved' : 'Saved for later'))
        .catch(() => showToast('Could not update your saves'));
    },
    [haptic, isPostSaved, showToast, togglePostSave],
  );

  const handleShare = useCallback(
    async (reel: { businessId: string; businessName: string; caption: string }) => {
      // `radius://` is the scheme registered in app.json, so this opens the
      // venue this reel belongs to inside RADIUS. Nothing is fabricated.
      const link = `radius://business/${reel.businessId}`;
      try {
        await Share.share(
          {
            title: `${reel.businessName} on RADIUS`,
            message: `${reel.businessName} on RADIUS\n\n“${reel.caption}”\n\nOpen the venue: ${link}`,
          },
          { dialogTitle: 'Share this reel' },
        );
      } catch {
        showToast('Could not open the share sheet');
      }
    },
    [showToast],
  );

  const commentCountFor = useCallback(
    (post: { id: string; commentCount: number }) =>
      Math.max(0, (post.commentCount ?? 0) + (commentDeltas[post.id] ?? 0)),
    [commentDeltas],
  );

  return (
    <View style={styles.root}>
      <GestureDetector gesture={gesture}>
        <View style={styles.stage} collapsable={false}>
          {posts.map((post, index) => (
            <ReelPage
              key={post.id}
              post={post}
              index={index}
              progress={progress}
              width={width}
              cardWidth={cardWidth}
              sideShift={sideShift}
              height={height}
              active={index === activeIndex}
              near={Math.abs(index - activeIndex) <= 1}
              liked={isPostLiked(post.id)}
              saved={isPostSaved(post.id)}
              likeCount={Math.max(0, (post.likeCount ?? 0) + (likeDeltas[post.id] ?? 0))}
              commentCount={commentCountFor(post)}
              topInset={insets.top}
              onLike={() => handleLike(post.id)}
              onSave={() => handleSave(post.id)}
              onComments={() => openComments({ id: post.id, authorName: post.authorName })}
              onShare={() => handleShare(post)}
              onOpenBusiness={() =>
                router.push({ pathname: '/business/[id]', params: { id: post.businessId } })
              }
              onBook={() =>
                router.push({ pathname: '/book/[id]', params: { id: post.businessId } })
              }
            />
          ))}

          {status === 'loading' && total === 0 ? (
            <View style={styles.stateWrap}>
              <ActivityIndicator color={colors.accent} />
              <AppText style={styles.stateText}>Gathering reels near you…</AppText>
            </View>
          ) : null}

          {status === 'error' && total === 0 ? (
            <View style={styles.stateWrap}>
              <EmptyState
                icon="cloud-offline-outline"
                title="Reels are out of reach"
                message={error ?? 'The feed could not be loaded.'}
                actionLabel="Try again"
                onAction={retry}
              />
            </View>
          ) : null}
        </View>
      </GestureDetector>

      <View
        style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 4 }]}
        pointerEvents="box-none">
        <Wordmark size="sm" />
        <View style={styles.segment}>
          {(
            [
              ['foryou', 'For you'],
              ['reviews', 'Reviews'],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === key }}
              onPress={() => changeMode(key)}>
              <AppText style={[styles.segmentText, mode === key && styles.segmentTextActive]}>
                {label}
              </AppText>
              {mode === key ? <View style={styles.segmentLine} /> : null}
            </Pressable>
          ))}
        </View>
        <View style={styles.demoPill}>
          <View style={styles.demoDot} />
          <AppText style={styles.demoText}>LIVE</AppText>
        </View>
      </View>

      <BottomSheet
        visible={Boolean(commentsFor)}
        onClose={closeComments}
        fullHeight
        title={`${comments.length} ${
          comments.length === 1 ? 'comment' : 'comments'
        }`}
        subtitle={commentsFor ? `On ${commentsFor.authorName}'s reel` : undefined}>
        <View style={styles.sheetBody}>
          {commentsStatus === 'loading' ? (
            <View style={styles.sheetState}>
              <ActivityIndicator color={colors.accent} />
              <AppText style={styles.stateText}>Loading comments…</AppText>
            </View>
          ) : commentsStatus === 'error' ? (
            <View style={styles.sheetState}>
              <AppText style={styles.sheetError}>
                {commentsError ?? 'Could not load comments.'}
              </AppText>
              <ScalePressable
                onPress={() => commentsFor && loadComments(commentsFor.id)}
                style={styles.retryButton}
                accessibilityRole="button"
                accessibilityLabel="Retry loading comments">
                <AppText style={styles.retryText}>Try again</AppText>
              </ScalePressable>
            </View>
          ) : comments.length === 0 ? (
            <View style={styles.sheetState}>
              <Ionicons name="chatbubble-outline" size={22} color={colors.textMuted} />
              <AppText style={styles.sheetEmpty}>No comments yet. Be the first.</AppText>
            </View>
          ) : (
            <ScrollView
              style={styles.commentScroll}
              contentContainerStyle={styles.commentList}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled">
              {comments.map((comment) => (
                <View key={comment.id} style={styles.commentRow}>
                  <View style={styles.commentAvatar}>
                    <AppText style={styles.commentInitial}>
                      {comment.authorName.charAt(0).toUpperCase() || '·'}
                    </AppText>
                  </View>
                  <View style={styles.commentCopy}>
                    <View style={styles.commentMeta}>
                      <AppText style={styles.commentName}>{comment.authorName}</AppText>
                      <AppText style={styles.commentDate}>{timeAgo(comment.createdAt)}</AppText>
                    </View>
                    <AppText style={styles.commentText}>{comment.text}</AppText>
                  </View>
                  {comment.userId === authUserId ? (
                    <Pressable
                      onPress={() => removeComment(comment)}
                      hitSlop={10}
                      style={styles.commentDelete}
                      accessibilityRole="button"
                      accessibilityLabel="Delete your comment">
                      <Ionicons name="trash-outline" size={15} color={colors.textMuted} />
                    </Pressable>
                  ) : null}
                </View>
              ))}
            </ScrollView>
          )}

          <View style={styles.commentComposer}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={isAuthenticated ? 'Add a comment…' : 'Sign in to comment'}
              placeholderTextColor={colors.textMuted}
              style={styles.commentInput}
              selectionColor={colors.accent}
              editable={isAuthenticated && !posting}
              maxLength={500}
              onSubmitEditing={submitComment}
              returnKeyType="send"
              accessibilityLabel="Comment field"
            />
            <ScalePressable
              onPress={submitComment}
              style={[
                styles.sendButton,
                (!draft.trim() || posting || !isAuthenticated) && styles.sendButtonDisabled,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Post comment">
              {posting ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Ionicons name="arrow-up" size={17} color={colors.white} />
              )}
            </ScalePressable>
          </View>
        </View>
      </BottomSheet>
    </View>
  );
}

interface ReelPageProps {
  post: Reel;
  index: number;
  progress: SharedValue<number>;
  width: number;
  cardWidth: number;
  sideShift: number;
  height: number;
  active: boolean;
  near: boolean;
  liked: boolean;
  saved: boolean;
  likeCount: number;
  commentCount: number;
  topInset: number;
  onLike: () => void;
  onSave: () => void;
  onComments: () => void;
  onShare: () => void;
  onOpenBusiness: () => void;
  onBook: () => void;
}

/**
 * One reel on the wheel.
 *
 * `progress` is the wheel position in cards, so `index - progress` says how far
 * this card is from the front: 0 is head-on, ±1 is one card round the turn.
 * Each card is translated to its place on the circle and rotated about its own
 * vertical axis by the same fraction, under one perspective. Adjacent cards
 * therefore sweep past each other as one surface turning, and the clip is the
 * only thing that ever sits flat.
 *
 * The tuck keeps the faces connected: a resting side card is under the front
 * card rather than beside it, and half way through a turn the two cards still
 * overlap in the middle instead of leaving a strip of background between them.
 *
 * Dragging right increases `progress`, so the reel in front travels right and
 * the next one arrives from the left: the wheel turns with the finger.
 */
function ReelPage({
  post,
  index,
  progress,
  width,
  cardWidth,
  sideShift,
  height,
  near,
  ...rest
}: ReelPageProps) {
  const pageStyle = useAnimatedStyle(() => {
    const offset = index - progress.value;
    const distance = Math.abs(offset);
    // Cards past the visible pair hold their last angle instead of spinning
    // right round, so a fast flick never flashes the back of the wheel.
    const turn = Math.max(-FADE_END, Math.min(FADE_END, offset));

    return {
      opacity: distance >= FADE_END ? 0 : 1,
      // Order matters. A transform array composes right to left, so the point
      // is scaled, then hinged about the card's own vertical axis, and only
      // then slid sideways in camera space: the card is placed on the circle
      // and hitched back at an angle, which is the cylinder.
      //
      // Translating before the rotate instead (translate last in the array)
      // slides the card along its own rotated plane, which is what collapsed
      // the depth cue into a flat shear. And a rotate with no lateral offset
      // leaves every card in the same centred box: the neighbours hinge in
      // place on top of the front reel, so their captions print across its
      // caption. The shift is what makes them peek beside it rather than
      // through it.
      transform: [
        { perspective: PERSPECTIVE },
        { translateX: turn * sideShift },
        { rotateY: `${turn * SIDE_ANGLE}deg` },
        { scale: 1 - Math.min(distance, 1) * (1 - SIDE_SCALE) },
      ],
    };
  });

  // A face turned away from the camera catches less light; the shading is what
  // sells the depth once the geometry has done its part.
  const shadeStyle = useAnimatedStyle(() => {
    const distance = Math.min(Math.abs(index - progress.value), 1);
    return { opacity: distance * 0.5 };
  });

  return (
    <Animated.View
      collapsable={false}
      style={[
        styles.page,
        { width: cardWidth, height, left: (width - cardWidth) / 2 },
        pageStyle,
      ]}
      pointerEvents="box-none">
      <View style={styles.card}>
        <Image
          source={post.media ?? post.businessCoverPath}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={220}
        />
        {near ? <ReelContent post={post} height={height} near={near} {...rest} /> : null}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.cardShade, shadeStyle]}
        />
      </View>
    </Animated.View>
  );
}

function ReelContent({
  post,
  height,
  active,
  near,
  liked,
  saved,
  likeCount,
  commentCount,
  topInset,
  onLike,
  onSave,
  onComments,
  onShare,
  onOpenBusiness,
  onBook,
}: Omit<ReelPageProps, 'index' | 'progress' | 'width' | 'cardWidth' | 'sideShift'>) {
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

  // Only the reel at the front of the cylinder plays.
  useEffect(() => {
    if (!post.video) return;
    if (!active) {
      player.pause();
      return;
    }
    if (touchedPaused) player.pause();
    else player.play();
  }, [active, post.video, player, touchedPaused]);

  const bottomReserve = 118;

  return (
    <View style={styles.pageContent} pointerEvents="box-none">
      {post.video && near ? (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
          allowsPictureInPicture={false}
          // A SurfaceView is composited outside the view hierarchy, so it
          // ignores the face's transform and stays flat during the swipe.
          // TextureView is drawn inside the hierarchy, so the reel itself
          // turns with its face. Neighbours are mounted (paused) so the
          // incoming reel shows its own video, not just its poster.
          surfaceType="textureView"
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
          <AppText style={styles.reelBadgeText}>REEL</AppText>
        </View>
      ) : null}

      {post.kind === 'video' && touchedPaused && active ? (
        <View style={styles.pauseIndicator} pointerEvents="none">
          <Ionicons name="play" size={30} color={colors.text} />
        </View>
      ) : null}

      <View style={[styles.rail, { bottom: bottomReserve + 92 }]}>
        <RailButton
          icon={liked ? 'heart' : 'heart-outline'}
          tint={liked ? colors.accent : colors.text}
          label={formatCount(likeCount)}
          onPress={onLike}
          accessibilityLabel={liked ? 'Unlike this reel' : 'Like this reel'}
        />
        <RailButton
          icon="chatbubble-outline"
          label={formatCount(commentCount)}
          onPress={onComments}
          accessibilityLabel="Open comments"
        />
        <RailButton
          icon={saved ? 'bookmark' : 'bookmark-outline'}
          tint={saved ? colors.accent : colors.text}
          label={saved ? 'Saved' : 'Save'}
          onPress={onSave}
          accessibilityLabel={saved ? 'Remove from saved' : 'Save this reel'}
        />
        <RailButton
          icon="paper-plane-outline"
          label="Share"
          onPress={onShare}
          accessibilityLabel="Share this reel"
        />
      </View>

      <View style={[styles.captionBlock, { paddingBottom: bottomReserve + 18 }]}>
        <View style={styles.businessRow}>
          <ScalePressable onPress={onOpenBusiness} style={styles.businessPill} scaleTo={0.97}>
            <Image
              source={post.businessCoverPath}
              style={styles.businessAvatar}
              contentFit="cover"
            />
            <View style={styles.businessPillCopy}>
              <AppText style={styles.businessName} numberOfLines={1}>
                {post.businessName}
              </AppText>
              <AppText style={styles.businessMeta} numberOfLines={1}>
                {post.businessNeighborhood} · {post.businessCuisine}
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
          {post.businessCoverPath ? (
            <AppText style={styles.costText}>
              {formatCost(post.businessCostForTwo ?? 0)} for two
            </AppText>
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
    </View>
  );
}

function RailButton({
  icon,
  label,
  tint = colors.text,
  onPress,
  accessibilityLabel,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  tint?: string;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.railButton, pressed && { opacity: 0.65 }]}>
      <View style={styles.railCircle}>
        <Ionicons name={icon} size={22} color={tint} />
      </View>
      <AppText style={styles.railLabel}>{label}</AppText>
    </Pressable>
  );
}

function formatCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value < 1000) return String(Math.round(value));
  if (value < 10000) return `${(value / 1000).toFixed(1)}k`;
  return `${Math.round(value / 1000)}k`;
}

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString();
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.backgroundDeep,
  },
  stage: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  page: {
    position: 'absolute',
    top: 0,
  },
  card: {
    flex: 1,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: colors.backgroundDeep,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  pageContent: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  cardShade: {
    backgroundColor: '#000',
  },
  stateWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 28,
  },
  stateText: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.textSecondary,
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
  rail: {
    position: 'absolute',
    right: 10,
    alignItems: 'center',
    gap: 16,
  },
  railButton: {
    alignItems: 'center',
    gap: 4,
    minWidth: 48,
  },
  railCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(9,7,7,0.42)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  railLabel: {
    fontFamily: fonts.semibold,
    fontSize: 9,
    color: colors.textSecondary,
  },
  captionBlock: {
    paddingLeft: spacing.lg,
    paddingRight: 74,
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
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 19,
    letterSpacing: 0.1,
    textTransform: 'uppercase',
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
  sheetBody: {
    flex: 1,
    gap: 6,
  },
  sheetState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 40,
  },
  sheetError: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    textAlign: 'center',
    color: colors.textSecondary,
  },
  sheetEmpty: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.textMuted,
  },
  retryButton: {
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  retryText: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    color: colors.text,
  },
  commentScroll: {
    flex: 1,
  },
  commentList: {
    gap: 16,
    paddingBottom: 12,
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
  commentDelete: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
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
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.35,
  },
});
