import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useToast } from '@/components/ui/Toast';
import { getBusiness } from '@/data/businesses';
import { listPublishedBusinesses } from '@/lib/businessApi';
import { useApp } from '@/lib/AppContext';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';
import type { Business, Review } from '@/types';

type Filter = 'all' | 'video' | 'photo';

export default function MyReviewsScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth();
  const { reviews, profile, hydrated, likedReviewIds } = useApp();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [businesses, setBusinesses] = useState<Business[]>([]);

  useEffect(() => {
    listPublishedBusinesses().then(setBusinesses).catch(() => setBusinesses([]));
  }, []);
  const [composerOpen, setComposerOpen] = useState(false);

  const mine = useMemo(
    () =>
      reviews
        .filter((review) => review.authorName === profile.name)
        .map((review) => ({
          review,
          business:
            businesses.find((b) => b.id === review.businessId) ?? getBusiness(review.businessId),
        })),
    [profile.name, reviews, businesses],
  );

  const videoCount = mine.filter((item) => item.review.isVideo).length;
  const photoCount = mine.filter((item) => item.review.media && !item.review.isVideo).length;
  const visible = mine.filter((item) => {
    if (filter === 'video') return Boolean(item.review.isVideo);
    if (filter === 'photo') return Boolean(item.review.media && !item.review.isVideo);
    return true;
  });
  const totalLikes = mine.reduce(
    (sum, item) => sum + item.review.likes + (likedReviewIds.includes(item.review.id) ? 1 : 0),
    0,
  );

  const suggestions = useMemo(() => {
    const bookingIds = new Set(
      mine.map((item) => item.review.businessId),
    );
    return businesses.filter(
      (business) =>
        business.bookingAvailable || mine.some((item) => item.review.businessId === business.id),
    )
      .sort((a, b) => {
        const aVisited = bookingIds.has(a.id) ? 1 : 0;
        const bVisited = bookingIds.has(b.id) ? 1 : 0;
        return bVisited - aVisited || b.rating - a.rating;
      })
      .slice(0, 6);
  }, [businesses, mine]);

  if (!ready) return null;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton
          icon="arrow-back"
          size={40}
          variant="glass"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">Reviews</AppText>
          <AppText style={styles.headerHint}>YOUR VISITS · DEMO</AppText>
        </View>
        <IconButton
          icon="create-outline"
          size={40}
          variant="glass"
          accessibilityLabel="Write a review"
          onPress={() => setComposerOpen(true)}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR NOTEBOOK</AppText>
          <SerifText size={35} lineHeight={38}>
            Rooms worth{'\n'}
            <SerifText size={35} italic color={colors.accent}>
              talking about.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Every photo, reel and note you have shared. Reviews stay attached to the place you
            visited and are visible on its profile.
          </AppText>
        </View>

        <View style={styles.statRow}>
          <Stat value={String(mine.length)} label="Reviews" />
          <Stat value={String(videoCount)} label="Videos" />
          <Stat value={String(photoCount)} label="Photos" />
          <Stat value={String(totalLikes)} label="Likes" />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          <FilterChip
            label="All"
            count={mine.length}
            active={filter === 'all'}
            onPress={() => setFilter('all')}
          />
          <FilterChip
            label="Video"
            count={videoCount}
            active={filter === 'video'}
            onPress={() => setFilter('video')}
          />
          <FilterChip
            label="Photo"
            count={photoCount}
            active={filter === 'photo'}
            onPress={() => setFilter('photo')}
          />
        </ScrollView>

        {!hydrated ? (
          <View style={styles.loadingNote}>
            <Ionicons name="hourglass-outline" size={15} color={colors.textMuted} />
            <AppText style={styles.loadingText}>Restoring your reviews…</AppText>
          </View>
        ) : visible.length > 0 ? (
          <View style={styles.list}>
            {visible.map(({ review, business }) => (
              <ReviewCard
                key={review.id}
                review={review}
                businessName={business?.name ?? 'A sample place'}
                businessCover={business?.cover}
                businessCategory={business?.categoryLabel}
                liked={likedReviewIds.includes(review.id)}
                onOpenBusiness={
                  business
                    ? () =>
                        router.push({
                          pathname: '/business/[id]',
                          params: { id: business.id },
                        })
                    : undefined
                }
                onEdit={() =>
                  business
                    ? router.push({ pathname: '/review/new', params: { id: business.id } })
                    : showToast('This listing is no longer available')
                }
              />
            ))}
          </View>
        ) : mine.length === 0 ? (
          <EmptyState
            icon="videocam-outline"
            title="No reviews yet"
            message="Your photos, reels and notes will live here once you review a place you have visited."
            actionLabel="Write your first review"
            onAction={() => setComposerOpen(true)}
          />
        ) : (
          <EmptyState
            icon={filter === 'video' ? 'videocam-outline' : 'image-outline'}
            title={filter === 'video' ? 'No video reviews yet' : 'No photo reviews yet'}
            message="You have written reviews, just not with this kind of media. Switch the filter or add a new visit."
            actionLabel="Show all reviews"
            onAction={() => setFilter('all')}
            compact
          />
        )}

        <View style={styles.writeCard}>
          <View style={styles.writeIcon}>
            <Ionicons name="sparkles" size={18} color={colors.accent} />
          </View>
          <View style={styles.writeCopy}>
            <AppText style={styles.writeTitle}>Been somewhere good lately?</AppText>
            <AppText style={styles.writeText}>
              Add a photo or video review and tag the business. Reviews are experience-based, not a
              general social feed.
            </AppText>
          </View>
          <Button label="Write" size="sm" onPress={() => setComposerOpen(true)} />
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Reviews and any attached media stay on this device with AsyncStorage. They are not
            uploaded, moderated or sent to the business in this demonstration.
          </AppText>
        </View>
      </ScrollView>

      <BottomSheet
        visible={composerOpen}
        onClose={() => setComposerOpen(false)}
        title="Which place did you visit?"
        subtitle="Pick a recent place to tag your review to.">
        <View style={styles.sheetList}>
          {suggestions.map((business) => (
            <ScalePressable
              key={business.id}
              scaleTo={0.985}
              onPress={() => {
                setComposerOpen(false);
                router.push({ pathname: '/review/new', params: { id: business.id } });
              }}
              style={styles.sheetRow}>
              <Image source={business.cover} style={styles.sheetImage} contentFit="cover" />
              <View style={styles.sheetCopy}>
                <AppText style={styles.sheetName}>{business.name}</AppText>
                <AppText style={styles.sheetMeta}>
                  {business.categoryLabel} · {business.neighborhood}
                </AppText>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </ScalePressable>
          ))}
        </View>
        <AppText style={styles.sheetHint}>
          Reviews can only be attached to a listed business. This is a demonstration composer.
        </AppText>
      </BottomSheet>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <AppText style={styles.statValue}>{value}</AppText>
      <AppText style={styles.statLabel}>{label}</AppText>
    </View>
  );
}

function FilterChip({
  label,
  count,
  active,
  onPress,
}: {
  label: string;
  count: number;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      style={[styles.filterChip, active && styles.filterChipActive]}>
      <AppText style={[styles.filterLabel, active && { color: colors.ink }]}>{label}</AppText>
      <View style={[styles.filterCount, active && styles.filterCountActive]}>
        <AppText style={[styles.filterCountText, active && { color: colors.ink }]}>{count}</AppText>
      </View>
    </Pressable>
  );
}

function ReviewCard({
  review,
  businessName,
  businessCover,
  businessCategory,
  liked,
  onOpenBusiness,
  onEdit,
}: {
  review: Review;
  businessName: string;
  businessCover?: Review['media'];
  businessCategory?: string;
  liked: boolean;
  onOpenBusiness?: () => void;
  onEdit: () => void;
}) {
  const mediaLabel = review.isVideo ? 'VIDEO REVIEW' : review.media ? 'PHOTO REVIEW' : 'WRITTEN REVIEW';

  return (
    <Pressable
      onPress={onOpenBusiness}
      disabled={!onOpenBusiness}
      accessibilityRole={onOpenBusiness ? 'button' : undefined}
      accessibilityLabel={`Review of ${businessName}`}
      style={({ pressed }) => [styles.card, pressed && onOpenBusiness && styles.cardPressed]}>
      {review.media ? (
        <View style={styles.cardMedia}>
          <Image source={review.media} style={StyleSheet.absoluteFill} contentFit="cover" />
          <LinearGradient
            colors={['rgba(8,8,8,0.05)', 'rgba(6,4,5,0.82)']}
            locations={[0.35, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.mediaTop}>
            <View style={styles.mediaPill}>
              <Ionicons
                name={review.isVideo ? 'videocam' : 'image'}
                size={10}
                color={colors.accent}
              />
              <AppText style={styles.mediaPillText}>{mediaLabel}</AppText>
            </View>
            {review.verified ? (
              <View style={styles.verifiedPill}>
                <Ionicons name="checkmark-circle" size={11} color={colors.accent} />
                <AppText style={styles.verifiedText}>VERIFIED VISIT</AppText>
              </View>
            ) : null}
          </View>
          <View style={styles.mediaBottom}>
            <View style={styles.businessRow}>
              {businessCover ? (
                <Image source={businessCover} style={styles.businessThumb} contentFit="cover" />
              ) : null}
              <View style={styles.businessCopy}>
                <AppText style={styles.businessName}>{businessName}</AppText>
                <AppText style={styles.businessMeta}>{businessCategory ?? 'Sample place'}</AppText>
              </View>
              <View style={styles.ratingPill}>
                <Ionicons name="star" size={10} color={colors.white} />
                <AppText style={styles.ratingPillText}>{review.rating}.0</AppText>
              </View>
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.cardTop}>
          <View style={styles.businessRow}>
            {businessCover ? (
              <Image source={businessCover} style={styles.businessThumb} contentFit="cover" />
            ) : null}
            <View style={styles.businessCopy}>
              <AppText style={styles.businessName}>{businessName}</AppText>
              <AppText style={styles.businessMeta}>
                {businessCategory ?? 'Sample place'} · {mediaLabel.toLowerCase()}
              </AppText>
            </View>
            <View style={styles.ratingPill}>
              <Ionicons name="star" size={10} color={colors.white} />
              <AppText style={styles.ratingPillText}>{review.rating}.0</AppText>
            </View>
          </View>
        </View>
      )}

      <View style={styles.cardBody}>
        <AppText style={styles.reviewText} numberOfLines={4}>
          {review.text}
        </AppText>
        {review.favoriteDish ? (
          <View style={styles.dishRow}>
            <Ionicons name="restaurant-outline" size={12} color={colors.accent} />
            <AppText style={styles.dishText}>{review.favoriteDish}</AppText>
          </View>
        ) : null}
        <View style={styles.cardFooter}>
          <AppText style={styles.date}>{review.dateLabel.toUpperCase()}</AppText>
          <View style={styles.footerMeta}>
            <View style={styles.likeRow}>
              <Ionicons
                name={liked ? 'heart' : 'heart-outline'}
                size={13}
                color={liked ? colors.accent : colors.textMuted}
              />
              <AppText style={styles.likeText}>{review.likes + (liked ? 1 : 0)}</AppText>
            </View>
            <Pressable
              onPress={onEdit}
              hitSlop={8}
              style={styles.editButton}
              accessibilityRole="button"
              accessibilityLabel="Write another review for this place">
              <Ionicons name="create-outline" size={13} color={colors.textSecondary} />
              <AppText style={styles.editText}>Review again</AppText>
            </Pressable>
          </View>
        </View>
      </View>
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
    letterSpacing: 0.9,
    color: colors.accent,
  },
  content: {
    paddingTop: 12,
  },
  hero: {
    paddingHorizontal: spacing.lg,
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
    maxWidth: 370,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: spacing.lg,
    marginTop: 20,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  statValue: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  statLabel: {
    fontFamily: fonts.medium,
    fontSize: 7.5,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  filterRow: {
    gap: 7,
    paddingHorizontal: spacing.lg,
    paddingTop: 20,
    paddingBottom: 16,
  },
  filterChip: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  filterChipActive: {
    backgroundColor: colors.white,
    borderColor: colors.white,
  },
  filterLabel: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  filterCount: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  filterCountActive: {
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  filterCountText: {
    fontFamily: fonts.bold,
    fontSize: 8,
    color: colors.textMuted,
  },
  list: {
    paddingHorizontal: spacing.lg,
    gap: 13,
  },
  card: {
    borderRadius: radii.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardPressed: {
    opacity: 0.94,
  },
  cardMedia: {
    height: 190,
    backgroundColor: colors.surfaceRaised,
  },
  mediaTop: {
    position: 'absolute',
    top: 11,
    left: 11,
    right: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mediaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.34)',
    backgroundColor: 'rgba(8,8,8,0.62)',
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  mediaPillText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(8,8,8,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  verifiedText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.7,
    color: colors.textSecondary,
  },
  mediaBottom: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 11,
  },
  businessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  businessThumb: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  businessCopy: {
    flex: 1,
    gap: 1,
  },
  businessName: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  businessMeta: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textSecondary,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  ratingPillText: {
    fontFamily: fonts.extrabold,
    fontSize: 9,
    color: colors.white,
  },
  cardTop: {
    padding: 12,
    paddingBottom: 0,
  },
  cardBody: {
    padding: 13,
    gap: 10,
  },
  reviewText: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  dishRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    backgroundColor: colors.accentFaint,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.16)',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  dishText: {
    fontFamily: fonts.semibold,
    fontSize: 9,
    color: colors.accent,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: 2,
  },
  date: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.textMuted,
  },
  footerMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  likeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  likeText: {
    fontFamily: fonts.semibold,
    fontSize: 9,
    color: colors.textMuted,
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  editText: {
    fontFamily: fonts.semibold,
    fontSize: 9,
    color: colors.textSecondary,
  },
  loadingNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.lg,
    paddingVertical: 24,
  },
  loadingText: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textMuted,
  },
  writeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginHorizontal: spacing.lg,
    marginTop: 24,
    padding: 13,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.2)',
    backgroundColor: colors.accentFaint,
  },
  writeIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  writeCopy: {
    flex: 1,
    gap: 2,
  },
  writeTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  writeText: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 26,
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
  sheetList: {
    gap: 8,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 9,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  sheetImage: {
    width: 46,
    height: 46,
    borderRadius: 12,
  },
  sheetCopy: {
    flex: 1,
    gap: 2,
  },
  sheetName: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  sheetMeta: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  sheetHint: {
    marginTop: 14,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
