import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { G, Path, Rect } from 'react-native-svg';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Avatar } from '@/components/ui/Avatar';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button, IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { Rating } from '@/components/ui/Rating';
import { Skeleton } from '@/components/ui/Skeleton';
import { Stars } from '@/components/ui/Stars';
import { useToast } from '@/components/ui/Toast';
import { getBusiness } from '@/data/businesses';
import { useApp } from '@/lib/AppContext';
import { isBusinessId } from '@/lib/businessApi';
import { costForTwoLabel, costValueLabel } from '@/lib/businessModel';
import { usePublicBusiness } from '@/lib/usePublicBusiness';
import {
  distanceKm,
  formatCost,
  formatDistance,
  formatPortion,
  formatServings,
  pluralize,
} from '@/lib/utils';
import { colors, fonts, radii, shadows, spacing } from '@/theme';
import type { MenuItem } from '@/types';

export default function BusinessScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const [scrolledPastHero, setScrolledPastHero] = useState(false);
  // A Supabase id always loads live data; bundled demo ids keep the sample listing.
  const live = isBusinessId(id);
  const { business: liveBusiness, loading: liveLoading } = usePublicBusiness(id);
  const demoBusiness = useMemo(() => (live ? undefined : getBusiness(id)), [id, live]);
  const business = live ? liveBusiness : demoBusiness;
  const {
    location,
    isBusinessSaved,
    toggleSavedBusiness,
    reviews,
    isReviewLiked,
    toggleReviewLike,
    haptic,
    trackBusinessView,
    businessAccount,
  } = useApp();
  const { showToast } = useToast();
  const [demoLoading, setDemoLoading] = useState(!live);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [menuItem, setMenuItem] = useState<MenuItem | null>(null);

  useEffect(() => {
    if (live) return;
    const timer = setTimeout(() => setDemoLoading(false), 420);
    return () => clearTimeout(timer);
  }, [live]);

  const loading = live ? liveLoading : demoLoading;

  useEffect(() => {
    if (business) trackBusinessView(business.id);
  }, [business, trackBusinessView]);

  const businessReviews = useMemo(
    () => (business ? reviews.filter((review) => review.businessId === business.id) : []),
    [business, reviews],
  );

  if (loading) {
    return <BusinessSkeleton topInset={insets.top} />;
  }

  if (!business) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 70 }]}>
        <EmptyState
          icon="storefront-outline"
          title="Place not found"
          message={
            live
              ? 'This listing is not available. It may be unpublished or removed.'
              : 'This listing may have moved. Head back and pick another place.'
          }
          actionLabel="Explore"
          onAction={() => router.replace('/')}
        />
      </View>
    );
  }

  const saved = isBusinessSaved(business.id);
  const distance = formatDistance(distanceKm(business, location));
  const offer = business.offers[0];
  // A venue editing its own menu sees the published version straight away.
  const menu =
    businessAccount.businessId === business.id && businessAccount.menu?.length
      ? businessAccount.menu
      : business.menu;
  const hasHours = business.hours.open !== '—' && business.hours.close !== '—';
  const hasAbout = Boolean(business.description.trim()) || business.vibes.length > 0;

  const share = async () => {
    try {
      await Share.share({
        message: `${business.name} · ${business.tagline}\n${business.address}\n\nFound on RADIUS.`,
      });
    } catch {
      showToast('Could not open the share sheet');
    }
  };

  const openMaps = () => {
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${business.name}, ${business.address}`,
    )}`;
    Linking.openURL(url).catch(() => showToast('Directions are unavailable in this preview'));
  };

  const call = () => {
    Linking.openURL(`tel:${business.phone.replace(/\s/g, '')}`).catch(() =>
      showToast('Calling is unavailable in this preview'),
    );
  };

  const writeReview = () => {
    router.push({ pathname: '/review/new', params: { id: business.id } });
  };

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => {
          const next = nativeEvent.contentOffset.y > 300;
          setScrolledPastHero((current) => (current === next ? current : next));
        }}
        contentContainerStyle={{ paddingBottom: 128 + insets.bottom }}>
        <View style={styles.hero}>
          <Image source={business.cover} style={StyleSheet.absoluteFill} contentFit="cover" transition={350} />
          <LinearGradient
            colors={['rgba(4,2,3,0.5)', 'rgba(4,2,3,0.04)', 'rgba(6,4,5,0.35)', 'rgba(8,8,8,0.98)']}
            locations={[0, 0.32, 0.66, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.heroContent}>
            <View style={styles.heroBadgeRow}>
              <View style={styles.heroBadge}>
                <View style={styles.liveDot} />
                <AppText style={styles.heroBadgeText}>
                  {hasHours
                    ? business.openNow
                      ? `OPEN UNTIL ${business.hours.close}`
                      : 'OPENS LATER'
                    : 'HOURS NOT LISTED'}
                </AppText>
              </View>
              <View style={styles.heroBadge}>
                <Ionicons name="location-outline" size={10} color={colors.text} />
                <AppText style={styles.heroBadgeText}>
                  {business.neighborhood.toUpperCase()}, {business.city.toUpperCase()}
                </AppText>
              </View>
            </View>
            <AppText style={styles.heroKicker}>{business.categoryLabel.toUpperCase()} · {business.cuisine.toUpperCase()}</AppText>
            <SerifText size={45} lineHeight={47} style={styles.heroTitle}>
              {business.name}
            </SerifText>
            <AppText style={styles.heroTagline}>{business.tagline}</AppText>
            <View style={styles.heroMeta}>
              {business.reviewCount > 0 ? (
                <Rating value={business.rating} count={business.reviewCount} size={13} />
              ) : (
                <AppText style={styles.heroMetaText}>NEW ON RADIUS</AppText>
              )}
              <View style={styles.metaDot} />
              <AppText style={styles.heroMetaText}>{costForTwoLabel(business)}</AppText>
              <View style={styles.metaDot} />
              <AppText style={styles.heroMetaText}>{distance} away</AppText>
            </View>
          </View>
        </View>

        {business.gallery.length > 0 ? (
        <View style={styles.photoStrip}>
          {business.gallery.slice(0, 3).map((image, index) => (
            <View key={index} style={styles.photoTile}>
              <Image source={image} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
              {index === 2 ? (
                <View style={styles.photoOverlay}>
                  <AppText style={styles.photoCount}>+{business.gallery.length}</AppText>
                </View>
              ) : null}
            </View>
          ))}
          <Pressable
            onPress={() => showToast('Full gallery is available in the full experience')}
            style={styles.photoTile}>
            <View style={styles.photoMore}>
              <Ionicons name="images-outline" size={17} color={colors.accent} />
              <AppText style={styles.photoMoreText}>Photos</AppText>
            </View>
          </Pressable>
        </View>
        ) : null}

        <View style={styles.quickActions}>
          <QuickAction icon="call-outline" label="Call" onPress={call} />
          <QuickAction icon="navigate-outline" label="Directions" onPress={openMaps} />
          <QuickAction
            icon={saved ? 'bookmark' : 'bookmark-outline'}
            label={saved ? 'Saved' : 'Save'}
            active={saved}
            onPress={() => {
              toggleSavedBusiness(business.id);
              haptic();
            }}
          />
          <QuickAction icon="share-social-outline" label="Share" onPress={share} />
        </View>

        {offer ? (
          <View style={styles.offerCard}>
            <View style={styles.offerIcon}>
              <Ionicons name="pricetag" size={17} color={colors.white} />
            </View>
            <View style={styles.offerCopy}>
              <AppText style={styles.offerEyebrow}>{offer.badge ?? 'OFFER'} · RADIUS EXCLUSIVE</AppText>
              <AppText style={styles.offerTitle}>{offer.title}</AppText>
              <AppText style={styles.offerDetail}>{offer.detail}</AppText>
            </View>
            <Ionicons name="arrow-forward" size={16} color={colors.accent} />
          </View>
        ) : null}

        {hasAbout ? (
          <View style={styles.section}>
            <SectionTitle eyebrow="The room" title="About this place" />
            {business.description.trim() ? (
              <AppText style={styles.description}>{business.description}</AppText>
            ) : null}
            {business.vibes.length > 0 ? (
              <View style={styles.vibeRow}>
                {business.vibes.map((vibe) => (
                  <Chip key={vibe} label={vibe} size="sm" />
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionTitle
            eyebrow="Know before you go"
            title="Good to know"
            action={hasHours ? (hoursOpen ? 'Hide hours' : 'All hours') : undefined}
            onAction={hasHours ? () => setHoursOpen((current) => !current) : undefined}
          />
          {business.facilities.length > 0 ? (
            <View style={styles.facilities}>
              {business.facilities.map((facility) => (
                <View key={facility} style={styles.facility}>
                  <Ionicons name="checkmark" size={13} color={colors.accent} />
                  <AppText style={styles.facilityText}>{facility}</AppText>
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.infoCard}>
            {hasHours ? (
              <>
                <View style={styles.infoRow}>
                  <View style={styles.infoIcon}>
                    <Ionicons name="time-outline" size={16} color={colors.textSecondary} />
                  </View>
                  <View style={styles.infoCopy}>
                    <AppText style={styles.infoLabel}>TODAY</AppText>
                    <AppText style={styles.infoValue}>
                      {business.hours.open} – {business.hours.close}
                    </AppText>
                  </View>
                  <View style={[styles.openPill, !business.openNow && styles.closedPill]}>
                    <AppText
                      style={[styles.openPillText, !business.openNow && { color: colors.textMuted }]}>
                      {business.openNow ? 'OPEN' : 'CLOSED'}
                    </AppText>
                  </View>
                </View>
                <View style={styles.infoDivider} />
              </>
            ) : null}
            {hoursOpen && hasHours ? (
              <View style={styles.hoursList}>
                {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(
                  (day, index) => (
                    <View key={day} style={styles.hoursRow}>
                      <AppText style={[styles.hoursDay, index === 6 && { color: colors.text }]}>{day}</AppText>
                      <AppText style={styles.hoursTime}>
                        {index === 1 ? 'Closed' : `${business.hours.open} – ${business.hours.close}`}
                      </AppText>
                    </View>
                  ),
                )}
              </View>
            ) : null}
            <View style={styles.infoDivider} />
            <View style={styles.infoRow}>
              <View style={styles.infoIcon}>
                <Ionicons name="location-outline" size={16} color={colors.textSecondary} />
              </View>
              <View style={styles.infoCopy}>
                <AppText style={styles.infoLabel}>ADDRESS</AppText>
                <AppText style={styles.infoValue}>{business.address}</AppText>
              </View>
            </View>
            <View style={styles.infoDivider} />
            <View style={styles.infoRow}>
              <View style={styles.infoIcon}>
                <Ionicons name="call-outline" size={16} color={colors.textSecondary} />
              </View>
              <View style={styles.infoCopy}>
                <AppText style={styles.infoLabel}>PHONE</AppText>
                <AppText style={styles.infoValue}>{business.phone}</AppText>
              </View>
              <Chip label="Call" size="sm" onPress={call} />
            </View>
          </View>
        </View>

        {menu && menu.length > 0 ? (
          <View style={styles.section}>
            <SectionTitle eyebrow="What to order" title="The menu" />
            <View style={styles.averageCard}>
              <View>
                <AppText style={styles.averageLabel}>AVERAGE COST FOR TWO</AppText>
                <AppText style={styles.averageValue}>{costValueLabel(business)}</AppText>
              </View>
              <View style={styles.averageDivider} />
              <View style={styles.averageNote}>
                <AppText style={styles.averageHint}>
                  Menu prices are listed separately below. Taxes and service may apply.
                </AppText>
              </View>
            </View>
            {menu.map((menuSection) => (
              <View key={menuSection.id} style={styles.menuSection}>
                <View style={styles.menuHeader}>
                  <AppText style={styles.menuTitle}>{menuSection.name}</AppText>
                  <AppText style={styles.menuCount}>
                    {pluralize(menuSection.items.length, 'dish').toUpperCase()}
                  </AppText>
                </View>
                {menuSection.items.map((item, index) => {
                  const portion = formatPortion(item);
                  const servings = formatServings(item);
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.name}${
                        portion ? `, ${portion}` : ''
                      }, ${formatCost(item.price)}`}
                      onPress={() => setMenuItem(item)}
                      style={({ pressed }) => [
                        styles.menuItem,
                        index !== menuSection.items.length - 1 && styles.menuItemBorder,
                        pressed && styles.menuItemPressed,
                      ]}>
                      <View style={styles.menuItemCopy}>
                        <View style={styles.menuNameRow}>
                          <AppText style={styles.menuName}>{item.name}</AppText>
                          {item.signature ? (
                            <View style={styles.signaturePill}>
                              <AppText style={styles.signatureText}>SIGNATURE</AppText>
                            </View>
                          ) : null}
                        </View>
                        {portion ? (
                          <View style={styles.portionRow}>
                            <View style={styles.portionPill}>
                              <Ionicons name="resize-outline" size={9} color={colors.accentHot} />
                              <AppText style={styles.portionText}>{portion}</AppText>
                            </View>
                            {servings ? (
                              <AppText style={styles.servingsText}>{servings}</AppText>
                            ) : null}
                          </View>
                        ) : null}
                        {item.description ? (
                          <AppText style={styles.menuDescription}>{item.description}</AppText>
                        ) : null}
                        {item.tags?.length ? (
                          <View style={styles.menuTags}>
                            {item.tags.map((tag) => (
                              <AppText key={tag} style={styles.menuTag}>
                                {tag.toUpperCase()}
                              </AppText>
                            ))}
                          </View>
                        ) : null}
                      </View>
                      <AppText style={styles.menuPrice}>{formatCost(item.price)}</AppText>
                    </Pressable>
                  );
                })}
              </View>
            ))}
            <AppText style={styles.menuNote}>
              {live
                ? 'Menu and prices are published by the venue. Average cost is an estimate, not a bill total.'
                : 'Sample menu and pricing. Average cost is an estimate, not a bill total.'}
            </AppText>
          </View>
        ) : live ? (
          <View style={styles.section}>
            <SectionTitle eyebrow="What to order" title="The menu" />
            <EmptyState
              icon="restaurant-outline"
              title="No menu yet"
              message="This venue has not published a menu. Check back before you visit."
              compact
            />
          </View>
        ) : null}

        {business.offers.length > 1 ? (
          <View style={styles.section}>
            <SectionTitle eyebrow="A little extra" title="Offers & experiences" />
            <View style={styles.offerList}>
              {business.offers.slice(1).map((extra) => (
                <View key={extra.id} style={styles.extraOffer}>
                  <View style={styles.extraOfferBadge}>
                    <AppText style={styles.extraOfferBadgeText}>{extra.badge ?? 'OFFER'}</AppText>
                  </View>
                  <View style={styles.extraOfferCopy}>
                    <AppText style={styles.extraOfferTitle}>{extra.title}</AppText>
                    <AppText style={styles.extraOfferDetail}>{extra.detail}</AppText>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionTitle
            eyebrow={
              businessReviews.length > 0
                ? live
                  ? pluralize(businessReviews.length, 'review')
                  : `${pluralize(businessReviews.length, 'review')} · sample data`
                : live
                  ? 'No reviews yet'
                  : 'No sample reviews'
            }
            title="What people say"
            action="Write a review"
            onAction={writeReview}
          />
          {businessReviews.length > 0 || !live ? (
          <View style={styles.ratingSummary}>
            <View style={styles.ratingBig}>
              <AppText style={styles.ratingValue}>{business.rating.toFixed(1)}</AppText>
              <Stars value={business.rating} size={13} gap={3} />
              <AppText style={styles.ratingCount}>{business.reviewCount} ratings</AppText>
            </View>
            <View style={styles.ratingBars}>
              {[
                ['5', 0.78],
                ['4', 0.15],
                ['3', 0.05],
                ['2', 0.01],
                ['1', 0.01],
              ].map(([star, value]) => (
                <View key={star} style={styles.ratingBarRow}>
                  <AppText style={styles.ratingBarLabel}>{star}</AppText>
                  <View style={styles.ratingBarTrack}>
                    <View style={[styles.ratingBarFill, { width: `${Number(value) * 100}%` }]} />
                  </View>
                </View>
              ))}
            </View>
          </View>
          ) : null}

          <View style={styles.reviewCta}>
            <ProfileAvatar size={36} />
            <AppText style={styles.reviewCtaText}>Been here? Share the details.</AppText>
            <Button label="Write" size="sm" onPress={writeReview} />
          </View>

          <View style={styles.reviewList}>
            {businessReviews.length > 0 ? (
              businessReviews.map((review) => (
                <View key={review.id} style={styles.review}>
                  <View style={styles.reviewTop}>
                    <Avatar source={review.authorAvatar} name={review.authorName} size={36} />
                    <View style={styles.reviewMeta}>
                      <View style={styles.reviewNameRow}>
                        <AppText style={styles.reviewName}>{review.authorName}</AppText>
                        {review.verified ? (
                          <View style={styles.verifiedPill}>
                            <Ionicons name="checkmark-circle" size={10} color={colors.accent} />
                            <AppText style={styles.verifiedText}>VERIFIED</AppText>
                          </View>
                        ) : null}
                      </View>
                      <View style={styles.reviewStars}>
                        <Stars value={review.rating} size={10} gap={2} />
                        <AppText style={styles.reviewDate}>{review.dateLabel}</AppText>
                      </View>
                    </View>
                  </View>
                  <AppText style={styles.reviewText}>{review.text}</AppText>
                  {review.favoriteDish ? (
                    <View style={styles.favoriteDish}>
                      <Ionicons name="restaurant-outline" size={11} color={colors.accent} />
                      <AppText style={styles.favoriteText}>Order the {review.favoriteDish}</AppText>
                    </View>
                  ) : null}
                  {review.media ? (
                    <View style={styles.reviewMedia}>
                      <Image source={review.media} style={StyleSheet.absoluteFill} contentFit="cover" />
                      {review.isVideo ? (
                        <View style={styles.reviewPlay}>
                          <Ionicons name="play" size={16} color={colors.white} />
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                  <View style={styles.reviewFooter}>
                    <Pressable
                      onPress={() => {
                        toggleReviewLike(review.id);
                        haptic();
                      }}
                      style={styles.reviewAction}>
                      <Ionicons
                        name={isReviewLiked(review.id) ? 'heart' : 'heart-outline'}
                        size={14}
                        color={isReviewLiked(review.id) ? colors.accent : colors.textMuted}
                      />
                      <AppText style={styles.reviewActionText}>
                        {review.likes + (isReviewLiked(review.id) ? 1 : 0)}
                      </AppText>
                    </Pressable>
                    <View style={styles.reviewAction}>
                      <Ionicons name="chatbubble-outline" size={13} color={colors.textMuted} />
                      <AppText style={styles.reviewActionText}>Reply</AppText>
                    </View>
                  </View>
                </View>
              ))
            ) : (
              <EmptyState
                icon="chatbubble-ellipses-outline"
                title="Be the first to review"
                message={
                  live
                    ? 'No one has reviewed this place yet. Share how your visit went.'
                    : 'This listing has no sample reviews yet. Your visit could start the conversation.'
                }
                actionLabel="Write a review"
                onAction={writeReview}
                compact
              />
            )}
          </View>
        </View>

        <View style={styles.section}>
          <SectionTitle eyebrow="Find it" title="Getting there" />
          <View style={styles.mapCard}>
            <MiniMap />
            <View style={styles.mapPin}>
              <Ionicons name="restaurant" size={15} color={colors.white} />
            </View>
            <View style={styles.mapLabel}>
              <AppText style={styles.mapLabelText}>{business.name}</AppText>
            </View>
          </View>
          <View style={styles.addressCard}>
            <View style={styles.addressCopy}>
              <AppText style={styles.addressTitle}>{business.neighborhood}, {business.city}</AppText>
              <AppText style={styles.addressText}>{business.address}</AppText>
              <AppText style={styles.addressDistance}>{distance} from {location.label}</AppText>
            </View>
            <Button label="Directions" icon="navigate" size="sm" onPress={openMaps} />
          </View>
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            {live
              ? 'This listing and its menu are published by the venue on RADIUS. Offers, reviews and availability are not shown for live listings yet, and reservations are simulated.'
              : 'This listing, menu, offer and its reviews are sample data. Directions open your maps app; reservations are simulated and clearly marked as demonstration.'}
          </AppText>
        </View>
      </ScrollView>

      {scrolledPastHero ? (
        <View
          pointerEvents="none"
          style={[styles.scrolledHeaderBg, { height: insets.top + 58 }]}
        />
      ) : null}
      <View style={[styles.heroTop, { paddingTop: insets.top + 6 }]}>
        <IconButton
          icon="arrow-back"
          size={42}
          iconSize={19}
          accessibilityLabel="Go back"
          onPress={() => router.back()}
        />
        <View style={styles.heroTopRight}>
          <IconButton
            icon="share-outline"
            size={42}
            iconSize={19}
            accessibilityLabel="Share place"
            onPress={share}
          />
          <IconButton
            icon={saved ? 'bookmark' : 'bookmark-outline'}
            size={42}
            iconSize={19}
            color={saved ? colors.accent : colors.text}
            accessibilityLabel={saved ? 'Remove from saved' : 'Save place'}
            onPress={() => {
              toggleSavedBusiness(business.id);
              haptic();
              showToast(saved ? 'Removed from saved places' : 'Saved to your places');
            }}
          />
        </View>
      </View>

      <View style={[styles.stickyBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.stickyCopy}>
          <AppText style={styles.stickyLabel}>AVERAGE FOR TWO</AppText>
          <AppText style={styles.stickyPrice}>{costValueLabel(business)}</AppText>
        </View>
        <View style={styles.stickyActions}>
          <IconButton
            icon={saved ? 'bookmark' : 'bookmark-outline'}
            size={46}
            variant="dark"
            color={saved ? colors.accent : colors.text}
            accessibilityLabel={saved ? 'Remove saved place' : 'Save place'}
            onPress={() => {
              toggleSavedBusiness(business.id);
              haptic();
            }}
          />
          <Button
            label={business.bookingAvailable ? business.bookingLabel ?? 'Book a table' : 'View menu'}
            icon="arrow-forward"
            onPress={() => {
              if (business.bookingAvailable) {
                router.push({ pathname: '/book/[id]', params: { id: business.id } });
              } else {
                showToast('Walk-ins only · booking is not available here');
              }
            }}
            style={styles.stickyButton}
          />
        </View>
      </View>

      <BottomSheet
        visible={Boolean(menuItem)}
        onClose={() => setMenuItem(null)}
        title={menuItem?.name}
        subtitle={
          menuItem
            ? [formatPortion(menuItem), formatServings(menuItem)].filter(Boolean).join(' · ') ||
              undefined
            : undefined
        }>
        {menuItem ? (
          <View style={styles.sheetBody}>
            {menuItem.image ? (
              <Image source={menuItem.image} style={styles.sheetImage} contentFit="cover" />
            ) : null}
            <View style={styles.sheetFacts}>
              <View style={styles.sheetFact}>
                <AppText style={styles.sheetFactLabel}>PORTION</AppText>
                <AppText style={styles.sheetFactValue}>
                  {formatPortion(menuItem) ?? 'Not published'}
                </AppText>
              </View>
              <View style={styles.sheetFactDivider} />
              <View style={styles.sheetFact}>
                <AppText style={styles.sheetFactLabel}>SERVINGS</AppText>
                <AppText style={styles.sheetFactValue}>
                  {formatServings(menuItem) ?? 'Not published'}
                </AppText>
              </View>
              <View style={styles.sheetFactDivider} />
              <View style={styles.sheetFact}>
                <AppText style={styles.sheetFactLabel}>PRICE</AppText>
                <AppText style={[styles.sheetFactValue, { color: colors.accentHot }]}>
                  {formatCost(menuItem.price)}
                </AppText>
              </View>
            </View>
            {menuItem.description ? (
              <AppText style={styles.sheetDescription}>{menuItem.description}</AppText>
            ) : null}
            {menuItem.tags?.length ? (
              <View style={styles.sheetTags}>
                {menuItem.tags.map((tag) => (
                  <AppText key={tag} style={styles.sheetTag}>
                    {tag.toUpperCase()}
                  </AppText>
                ))}
              </View>
            ) : null}
            <AppText style={styles.sheetNote}>
              Portion sizes are published by the venue. Where a size is not listed, the venue has not
              provided one.
            </AppText>
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}

function SectionTitle({
  eyebrow,
  title,
  action,
  onAction,
}: {
  eyebrow: string;
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionTitleRow}>
      <View style={styles.sectionTitleCopy}>
        <AppText style={styles.sectionEyebrow}>{eyebrow.toUpperCase()}</AppText>
        <SerifText size={27} lineHeight={30} style={styles.sectionTitle}>
          {title}
        </SerifText>
      </View>
      {action && onAction ? (
        <Pressable onPress={onAction} style={styles.sectionAction}>
          <AppText style={styles.sectionActionText}>{action}</AppText>
          <Ionicons name="arrow-forward" size={12} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

function QuickAction({
  icon,
  label,
  onPress,
  active = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.quickAction, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <View style={[styles.quickIcon, active && styles.quickIconActive]}>
        <Ionicons name={icon} size={17} color={active ? colors.white : colors.textSecondary} />
      </View>
      <AppText style={[styles.quickLabel, active && { color: colors.accent }]}>{label}</AppText>
    </Pressable>
  );
}

function MiniMap() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 360 180" preserveAspectRatio="xMidYMid slice">
      <Rect width="360" height="180" fill="#0B100D" />
      <G stroke="#2C1A1F" fill="none" strokeLinecap="round">
        <Path d="M0 40 L360 70" strokeWidth="16" />
        <Path d="M0 130 L360 110" strokeWidth="12" />
        <Path d="M80 -10 L120 190" strokeWidth="14" />
        <Path d="M245 -10 L220 190" strokeWidth="10" />
      </G>
      <G stroke="#3A2027" fill="none" strokeWidth="1" opacity="0.7">
        <Path d="M0 40 L360 70" />
        <Path d="M0 130 L360 110" />
        <Path d="M80 -10 L120 190" />
        <Path d="M245 -10 L220 190" />
      </G>
      <Rect x="135" y="82" width="46" height="28" rx="4" fill="#101812" />
      <Rect x="260" y="24" width="52" height="34" rx="4" fill="#101812" />
    </Svg>
  );
}

function BusinessSkeleton({ topInset }: { topInset: number }) {
  return (
    <View style={styles.root}>
      <Skeleton height={400} borderRadius={0} />
      <View style={{ paddingTop: topInset }}>
        <View style={styles.skeletonContent}>
          <Skeleton width="80%" height={40} borderRadius={10} />
          <Skeleton width="45%" height={14} />
          <Skeleton width="60%" height={12} />
          <View style={styles.skeletonRow}>
            <Skeleton width="23%" height={64} borderRadius={18} />
            <Skeleton width="23%" height={64} borderRadius={18} />
            <Skeleton width="23%" height={64} borderRadius={18} />
            <Skeleton width="23%" height={64} borderRadius={18} />
          </View>
          <Skeleton height={130} borderRadius={22} />
          <Skeleton height={20} width={170} />
          <Skeleton height={90} borderRadius={16} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  hero: {
    height: 470,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  scrolledHeaderBg: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    zIndex: 9,
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  heroTop: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  heroTopRight: {
    flexDirection: 'row',
    gap: 8,
  },
  heroContent: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: 24,
  },
  heroBadgeRow: {
    flexDirection: 'row',
    gap: 7,
    flexWrap: 'wrap',
    marginBottom: 10,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(8,8,8,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  liveDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  heroBadgeText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.text,
  },
  heroKicker: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.3,
    color: colors.accent,
    marginBottom: 4,
  },
  heroTitle: {
    color: colors.white,
  },
  heroTagline: {
    fontFamily: fonts.displayItalic,
    fontSize: 15,
    color: colors.textSecondary,
    marginTop: 2,
  },
  heroMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 10,
    flexWrap: 'wrap',
  },
  heroMetaText: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.textMuted,
  },
  photoStrip: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.lg,
    marginTop: 10,
  },
  photoTile: {
    flex: 1,
    height: 64,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  photoOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(6,4,5,0.56)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoCount: {
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.text,
  },
  photoMore: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
  },
  photoMoreText: {
    fontFamily: fonts.semibold,
    fontSize: 8,
    color: colors.textSecondary,
  },
  quickActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginTop: 18,
  },
  quickAction: {
    alignItems: 'center',
    gap: 5,
    width: '23%',
  },
  quickIcon: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickIconActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  quickLabel: {
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    color: colors.textSecondary,
  },
  offerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: spacing.lg,
    marginTop: 22,
    padding: 14,
    borderRadius: radii.lg,
    backgroundColor: 'rgba(208,0,50,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.24)',
  },
  offerIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offerCopy: {
    flex: 1,
    gap: 2,
  },
  offerEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  offerTitle: {
    fontFamily: fonts.bold,
    fontSize: 12.5,
    color: colors.text,
  },
  offerDetail: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  section: {
    marginTop: 32,
    paddingHorizontal: spacing.lg,
    gap: 14,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionTitleCopy: {
    flex: 1,
    gap: 4,
  },
  sectionEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.3,
    color: colors.textMuted,
  },
  sectionTitle: {
    color: colors.text,
  },
  sectionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingBottom: 4,
  },
  sectionActionText: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  description: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 21,
    color: colors.textSecondary,
  },
  vibeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  facilities: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  facility: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  facilityText: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textSecondary,
  },
  infoCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    padding: 14,
    gap: 12,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  infoIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCopy: {
    flex: 1,
    gap: 2,
  },
  infoLabel: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 0.9,
    color: colors.textMuted,
  },
  infoValue: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.text,
  },
  openPill: {
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: colors.accentSoft,
  },
  closedPill: {
    backgroundColor: colors.surfaceRaised,
  },
  openPillText: {
    fontFamily: fonts.extrabold,
    fontSize: 7,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  infoDivider: {
    height: 1,
    backgroundColor: colors.border,
  },
  hoursList: {
    gap: 7,
    paddingLeft: 45,
  },
  hoursRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  hoursDay: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.textMuted,
  },
  hoursTime: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.textSecondary,
  },
  averageCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  averageLabel: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 0.9,
    color: colors.textMuted,
  },
  averageValue: {
    fontFamily: fonts.bold,
    fontSize: 20,
    color: colors.text,
    marginTop: 3,
  },
  averageDivider: {
    width: 1,
    height: 38,
    backgroundColor: colors.border,
  },
  averageNote: {
    flex: 1,
  },
  averageHint: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  menuSection: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    overflow: 'hidden',
  },
  menuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  menuTitle: {
    fontFamily: fonts.display,
    fontSize: 16,
    lineHeight: 19,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.text,
  },
  menuCount: {
    fontFamily: fonts.medium,
    fontSize: 9,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  menuItem: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
  },
  menuItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  menuItemPressed: {
    opacity: 0.7,
  },
  portionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 5,
  },
  portionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentFaint,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  portionText: {
    fontFamily: fonts.bold,
    fontSize: 9.5,
    color: colors.accentHot,
  },
  servingsText: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  sheetBody: {
    gap: 14,
  },
  sheetImage: {
    width: '100%',
    height: 190,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceRaised,
  },
  sheetFacts: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    paddingVertical: 12,
  },
  sheetFact: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  sheetFactLabel: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.textMuted,
  },
  sheetFactValue: {
    fontFamily: fonts.bold,
    fontSize: 12.5,
    color: colors.text,
  },
  sheetFactDivider: {
    width: 1,
    height: 26,
    backgroundColor: colors.border,
  },
  sheetDescription: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  sheetTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  sheetTag: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 0.8,
    color: colors.textSecondary,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  sheetNote: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
  },
  menuItemCopy: {
    flex: 1,
    gap: 3,
  },
  menuNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  menuName: {
    fontFamily: fonts.semibold,
    fontSize: 13.5,
    color: colors.text,
  },
  signaturePill: {
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
    backgroundColor: colors.accentSoft,
  },
  signatureText: {
    fontFamily: fonts.extrabold,
    fontSize: 5.5,
    letterSpacing: 0.6,
    color: colors.accent,
  },
  menuDescription: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    color: colors.textMuted,
  },
  menuTags: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 2,
  },
  menuTag: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.6,
    color: colors.textSecondary,
  },
  menuPrice: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  menuNote: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
    marginTop: -4,
  },
  offerList: {
    gap: 8,
  },
  extraOffer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  extraOfferBadge: {
    borderRadius: radii.xs,
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: colors.accent,
  },
  extraOfferBadgeText: {
    fontFamily: fonts.extrabold,
    fontSize: 7,
    letterSpacing: 0.6,
    color: colors.white,
  },
  extraOfferCopy: {
    flex: 1,
    gap: 2,
  },
  extraOfferTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  extraOfferDetail: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  ratingSummary: {
    flexDirection: 'row',
    gap: 20,
    alignItems: 'center',
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  ratingBig: {
    alignItems: 'center',
    gap: 4,
    width: 96,
  },
  ratingValue: {
    fontFamily: fonts.extrabold,
    fontSize: 34,
    lineHeight: 37,
    color: colors.text,
  },
  ratingCount: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  ratingBars: {
    flex: 1,
    gap: 4,
  },
  ratingBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ratingBarLabel: {
    fontFamily: fonts.medium,
    fontSize: 8,
    color: colors.textMuted,
    width: 7,
  },
  ratingBarTrack: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
  },
  ratingBarFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  reviewCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    paddingRight: 12,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reviewCtaText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  reviewList: {
    gap: 10,
  },
  review: {
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    gap: 10,
  },
  reviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  reviewMeta: {
    flex: 1,
    gap: 3,
  },
  reviewNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reviewName: {
    fontFamily: fonts.bold,
    fontSize: 11.5,
    color: colors.text,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  verifiedText: {
    fontFamily: fonts.bold,
    fontSize: 5.5,
    letterSpacing: 0.6,
    color: colors.accent,
  },
  reviewStars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  reviewDate: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.textMuted,
  },
  reviewText: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  favoriteDish: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.accentFaint,
  },
  favoriteText: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    color: colors.accent,
  },
  reviewMedia: {
    height: 160,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  reviewPlay: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 2,
  },
  reviewFooter: {
    flexDirection: 'row',
    gap: 16,
    paddingTop: 2,
  },
  reviewAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  reviewActionText: {
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
  mapCard: {
    height: 170,
    borderRadius: radii.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    position: 'relative',
  },
  mapPin: {
    position: 'absolute',
    left: '48%',
    top: '44%',
    width: 38,
    height: 38,
    borderRadius: 19,
    marginLeft: -19,
    marginTop: -19,
    backgroundColor: colors.accent,
    borderWidth: 3,
    borderColor: 'rgba(8,8,8,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.accent,
  },
  mapLabel: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(8,8,8,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  mapLabelText: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    color: colors.text,
  },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  addressCopy: {
    flex: 1,
    gap: 2,
  },
  addressTitle: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  addressText: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  addressDistance: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    color: colors.accent,
    marginTop: 2,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 30,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  demoText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    color: colors.textMuted,
  },
  stickyBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  stickyCopy: {
    gap: 1,
  },
  stickyLabel: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.textMuted,
  },
  stickyPrice: {
    fontFamily: fonts.bold,
    fontSize: 18,
    color: colors.text,
  },
  stickyActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stickyButton: {
    minWidth: 165,
  },
  skeletonContent: {
    padding: 20,
    gap: 12,
    marginTop: -70,
  },
  skeletonRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
});
