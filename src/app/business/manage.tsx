import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Avatar } from '@/components/ui/Avatar';
import { Button, IconButton } from '@/components/ui/Button';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useToast } from '@/components/ui/Toast';
import { DEMO_RESERVATIONS } from '@/data/account';
import { getBusiness } from '@/data/businesses';
import { useApp } from '@/lib/AppContext';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { formatCost, pluralize } from '@/lib/utils';
import { colors, fonts, radii, shadows, spacing } from '@/theme';

type ReservationStatus = 'pending' | 'confirmed' | 'declined' | 'seated';

interface ManagedReservation {
  id: string;
  guest: string;
  guests: number;
  time: string;
  date: string;
  status: ReservationStatus;
  note: string;
  initials: string;
}

const INITIAL_RESERVATIONS: ManagedReservation[] = DEMO_RESERVATIONS.map((reservation) => ({
  ...reservation,
  status: reservation.status as ReservationStatus,
}));

const PUBLIC_BUSINESS_ID = 'miso-and-ember';

export default function BusinessManageScreen() {
  const insets = useSafeAreaInsets();
  // Reservations are guest data for the venue; only a signed-in account may
  // open the dashboard (it is also linked from the signed-in profile).
  const { ready } = useRequireAuth('/business/manage');
  const { businessAccount, reviews, haptic } = useApp();
  const { showToast } = useToast();
  const [day, setDay] = useState<'Today' | 'Tomorrow'>('Today');
  const [reservations, setReservations] = useState<ManagedReservation[]>(INITIAL_RESERVATIONS);

  const publicBusiness = getBusiness(PUBLIC_BUSINESS_ID);
  const accountReviews = reviews.filter((review) => review.businessId === PUBLIC_BUSINESS_ID);
  const accountOffers = businessAccount.offers ?? [];
  const visibleReservations = reservations.filter((reservation) => reservation.date === day);
  const pendingCount = visibleReservations.filter(
    (reservation) => reservation.status === 'pending',
  ).length;
  const confirmedCount = visibleReservations.filter(
    (reservation) => reservation.status === 'confirmed',
  ).length;

  const updateStatus = (id: string, status: ReservationStatus) => {
    setReservations((current) =>
      current.map((reservation) =>
        reservation.id === id ? { ...reservation, status } : reservation,
      ),
    );
    haptic();
  };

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
          <AppText variant="title">Business</AppText>
          <AppText style={styles.headerHint}>DEMO DASHBOARD</AppText>
        </View>
        <IconButton
          icon="open-outline"
          size={40}
          variant="glass"
          accessibilityLabel="View public profile"
          onPress={() =>
            router.push({ pathname: '/business/[id]', params: { id: PUBLIC_BUSINESS_ID } })
          }
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={styles.heroCard}>
          <Image source={businessAccount.cover} style={StyleSheet.absoluteFill} contentFit="cover" />
          <LinearGradient
            colors={['rgba(4,2,3,0.2)', 'rgba(5,3,4,0.62)', 'rgba(8,8,8,0.98)']}
            locations={[0, 0.55, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.heroTop}>
            <View style={styles.verifiedPill}>
              <Ionicons name="checkmark-circle" size={11} color={colors.accent} />
              <AppText style={styles.verifiedText}>VERIFIED BUSINESS</AppText>
            </View>
            <View style={styles.livePill}>
              <View style={styles.liveDot} />
              <AppText style={styles.liveText}>OPEN NOW</AppText>
            </View>
          </View>
          <View style={styles.heroBottom}>
            <AppText style={styles.heroEyebrow}>
              {businessAccount.category.toUpperCase()} · {businessAccount.cuisine.toUpperCase()}
            </AppText>
            <SerifText size={34} lineHeight={37} style={styles.heroTitle}>
              {businessAccount.name}
            </SerifText>
            <AppText style={styles.heroTagline} numberOfLines={1}>
              {businessAccount.tagline}
            </AppText>
            <View style={styles.heroActions}>
              <Button
                label="Edit profile"
                icon="create-outline"
                size="sm"
                onPress={() => router.push('/business/edit')}
              />
              <Button
                label="New offer"
                icon="pricetag-outline"
                size="sm"
                variant="secondary"
                onPress={() => router.push('/business/new-offer')}
              />
            </View>
          </View>
        </View>

        <View style={styles.statRow}>
          <Metric value="1.2k" label="Views" icon="eye-outline" />
          <Metric value="248" label="Saves" icon="bookmark-outline" />
          <Metric value={String(confirmedCount + 28)} label="Bookings" icon="calendar-outline" />
          <Metric
            value={(publicBusiness?.rating ?? 4.8).toFixed(1)}
            label="Rating"
            icon="star-outline"
          />
        </View>

        <View style={styles.quickGrid}>
          <QuickTile
            icon="create-outline"
            title="Edit profile"
            detail="Photos, hours, facilities"
            onPress={() => router.push('/business/edit')}
          />
          <QuickTile
            icon="pricetag-outline"
            title="Offers"
            detail={`${accountOffers.length} live`}
            onPress={() => router.push('/business/new-offer')}
          />
          <QuickTile
            icon="restaurant-outline"
            title="Menu"
            detail="Dishes & portions"
            onPress={() => router.push('/business/menu')}
            wide
          />
          <QuickTile
            icon="calendar-outline"
            title="Reservations"
            detail={`${pendingCount} to review`}
            onPress={() => showToast('Reservation controls are on this screen')}
          />
          <QuickTile
            icon="images-outline"
            title="Content"
            detail="Reels & photos"
            onPress={() => showToast('Content publishing is not connected in this build')}
          />
        </View>

        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleWrap}>
            <AppText style={styles.sectionEyebrow}>FRONT OF HOUSE</AppText>
            <SerifText size={27}>The reservation book</SerifText>
          </View>
          <AppText style={styles.sectionHint}>SAMPLE ONLY</AppText>
        </View>

        <View style={styles.dayRow}>
          {(['Today', 'Tomorrow'] as const).map((option) => {
            const count = reservations.filter((reservation) => reservation.date === option).length;
            return (
              <Pressable
                key={option}
                onPress={() => setDay(option)}
                accessibilityRole="tab"
                accessibilityState={{ selected: day === option }}
                style={[styles.dayChip, day === option && styles.dayChipActive]}>
                <AppText style={[styles.dayText, day === option && { color: colors.white }]}>
                  {option}
                </AppText>
                <View style={[styles.dayCount, day === option && styles.dayCountActive]}>
                  <AppText
                    style={[styles.dayCountText, day === option && { color: colors.white }]}>
                    {count}
                  </AppText>
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.reservationList}>
          {visibleReservations.map((reservation) => (
            <View key={reservation.id} style={styles.reservationCard}>
              <View style={styles.reservationMain}>
                <View style={styles.timeBlock}>
                  <AppText style={styles.timeValue}>{reservation.time.replace(' ', '')}</AppText>
                  <AppText style={styles.timeGuests}>
                    {pluralize(reservation.guests, 'guest')}
                  </AppText>
                </View>
                <View style={styles.reservationCopy}>
                  <View style={styles.reservationNameRow}>
                    <AppText style={styles.guestName}>{reservation.guest}</AppText>
                    <StatusBadge status={reservation.status} />
                  </View>
                  <AppText style={styles.guestNote} numberOfLines={1}>
                    {reservation.note}
                  </AppText>
                </View>
                <Avatar name={reservation.guest} size={34} />
              </View>

              {reservation.status === 'pending' ? (
                <View style={styles.reservationActions}>
                  <Button
                    label="Confirm"
                    size="sm"
                    onPress={() => {
                      updateStatus(reservation.id, 'confirmed');
                      showToast(`${reservation.guest} confirmed`, 'success');
                    }}
                    style={styles.actionButton}
                  />
                  <Button
                    label="Decline"
                    size="sm"
                    variant="danger"
                    onPress={() => {
                      updateStatus(reservation.id, 'declined');
                      showToast('Demo reservation declined');
                    }}
                    style={styles.actionButton}
                  />
                </View>
              ) : reservation.status === 'confirmed' ? (
                <View style={styles.reservationActions}>
                  <Button
                    label="Mark seated"
                    size="sm"
                    variant="secondary"
                    icon="checkmark-outline"
                    onPress={() => {
                      updateStatus(reservation.id, 'seated');
                      showToast(`${reservation.guest} marked as seated`, 'success');
                    }}
                    style={styles.actionButton}
                  />
                  <Button
                    label="No-show"
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      updateStatus(reservation.id, 'declined');
                      showToast('Demo reservation marked as a no-show');
                    }}
                    style={styles.actionButton}
                  />
                </View>
              ) : null}
            </View>
          ))}
        </View>

        <View style={styles.reservationNote}>
          <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.reservationNoteText}>
            Reservation status changes are local to this session. Guest details are fictional sample
            data.
          </AppText>
        </View>

        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleWrap}>
            <AppText style={styles.sectionEyebrow}>PROMOTIONS</AppText>
            <SerifText size={27}>Current offers</SerifText>
          </View>
          <Pressable
            onPress={() => router.push('/business/new-offer')}
            hitSlop={8}
            accessibilityRole="button">
            <AppText style={styles.sectionAction}>+ New offer</AppText>
          </Pressable>
        </View>

        <View style={styles.offerList}>
          {accountOffers.length > 0 ? (
            accountOffers.map((offer) => (
              <View key={offer.id} style={styles.offerCard}>
                <View style={styles.offerIcon}>
                  <Ionicons name="pricetag" size={16} color={colors.white} />
                </View>
                <View style={styles.offerCopy}>
                  <View style={styles.offerTitleRow}>
                    <AppText style={styles.offerTitle}>{offer.title}</AppText>
                    <View style={styles.offerLive}>
                      <View style={styles.offerLiveDot} />
                      <AppText style={styles.offerLiveText}>LIVE · DEMO</AppText>
                    </View>
                  </View>
                  <AppText style={styles.offerDetail}>{offer.detail}</AppText>
                </View>
              </View>
            ))
          ) : (
            <View style={styles.emptyOffers}>
              <Ionicons name="pricetag-outline" size={20} color={colors.accent} />
              <View style={styles.emptyOffersCopy}>
                <AppText style={styles.emptyOffersTitle}>No offers yet</AppText>
                <AppText style={styles.emptyOffersText}>
                  Add a sample offer to see how it would appear.
                </AppText>
              </View>
              <Button
                label="Add"
                size="sm"
                onPress={() => router.push('/business/new-offer')}
              />
            </View>
          )}
        </View>

        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleWrap}>
            <AppText style={styles.sectionEyebrow}>RECENTLY</AppText>
            <SerifText size={27}>What guests said</SerifText>
          </View>
          <Pressable
            onPress={() =>
              router.push({ pathname: '/business/[id]', params: { id: PUBLIC_BUSINESS_ID } })
            }
            hitSlop={8}
            accessibilityRole="button">
            <AppText style={styles.sectionAction}>View profile</AppText>
          </Pressable>
        </View>

        <View style={styles.reviewList}>
          {accountReviews.slice(0, 2).map((review) => (
            <View key={review.id} style={styles.reviewCard}>
              <View style={styles.reviewTop}>
                <Avatar source={review.authorAvatar} name={review.authorName} size={32} />
                <View style={styles.reviewCopy}>
                  <AppText style={styles.reviewName}>{review.authorName}</AppText>
                  <AppText style={styles.reviewMeta}>
                    {review.verified ? 'Verified visit · ' : ''}
                    {review.dateLabel}
                  </AppText>
                </View>
                <View style={styles.reviewRating}>
                  <Ionicons name="star" size={10} color={colors.white} />
                  <AppText style={styles.reviewRatingText}>{review.rating}</AppText>
                </View>
              </View>
              <AppText style={styles.reviewText} numberOfLines={3}>
                {review.text}
              </AppText>
            </View>
          ))}
        </View>

        <View style={styles.contentCard}>
          <View style={styles.contentCopy}>
            <AppText style={styles.contentEyebrow}>CONTENT STUDIO</AppText>
            <SerifText size={25}>Show the room</SerifText>
            <AppText style={styles.contentText}>
              Publish promotional reels, new menu launches and event announcements. Not available in
              this first stage.
            </AppText>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.contentRow}>
            {(publicBusiness?.gallery ?? []).slice(0, 4).map((image, index) => (
              <Pressable
                key={index}
                onPress={() => showToast('Content publishing is not connected in this build')}
                style={styles.contentTile}
                accessibilityRole="button"
                accessibilityLabel="Promotional content preview">
                <Image source={image} style={StyleSheet.absoluteFill} contentFit="cover" />
                <LinearGradient
                  colors={['rgba(8,8,8,0.02)', 'rgba(6,4,5,0.72)']}
                  style={StyleSheet.absoluteFill}
                />
                {index === 0 ? (
                  <View style={styles.reelBadge}>
                    <Ionicons name="play" size={10} color={colors.white} />
                    <AppText style={styles.reelText}>REEL</AppText>
                  </View>
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <View style={styles.accountCard}>
          <View style={styles.accountRow}>
            <View style={styles.accountIcon}>
              <Ionicons name="storefront-outline" size={17} color={colors.accent} />
            </View>
            <View style={styles.accountCopy}>
              <AppText style={styles.accountLabel}>Business account</AppText>
              <AppText style={styles.accountMeta}>
                {businessAccount.phone} · {formatCost(businessAccount.costForTwo)} for two
              </AppText>
            </View>
            <IconButton
              icon="create-outline"
              size={34}
              iconSize={15}
              variant="dark"
              accessibilityLabel="Edit business details"
              onPress={() => router.push('/business/edit')}
            />
          </View>
          <View style={styles.accountAddress}>
            <Ionicons name="location-outline" size={13} color={colors.textMuted} />
            <AppText style={styles.accountAddressText}>{businessAccount.address}</AppText>
          </View>
          <View style={styles.accountAddress}>
            <Ionicons name="time-outline" size={13} color={colors.textMuted} />
            <AppText style={styles.accountAddressText}>
              {businessAccount.hours ?? 'Opening hours not set'}
            </AppText>
          </View>
          {businessAccount.facilities?.length ? (
            <View style={styles.accountFacilities}>
              {businessAccount.facilities.slice(0, 5).map((facility) => (
                <View key={facility} style={styles.accountFacility}>
                  <Ionicons name="checkmark" size={10} color={colors.accent} />
                  <AppText style={styles.accountFacilityText}>{facility}</AppText>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            This dashboard is a visual demonstration. Insights, reservations, offers and account
            changes are stored locally and are not connected to a live business system.
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

function Metric({
  value,
  label,
  icon,
}: {
  value: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={styles.metric}>
      <Ionicons name={icon} size={14} color={colors.textMuted} />
      <AppText style={styles.metricValue}>{value}</AppText>
      <AppText style={styles.metricLabel}>{label}</AppText>
    </View>
  );
}

function QuickTile({
  icon,
  title,
  detail,
  onPress,
  wide,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail: string;
  onPress: () => void;
  wide?: boolean;
}) {
  return (
    <ScalePressable
      onPress={onPress}
      scaleTo={0.97}
      style={[styles.quickTile, wide && styles.quickTileWide]}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}`}>
      <View style={styles.quickIcon}>
        <Ionicons name={icon} size={17} color={colors.accent} />
      </View>
      <AppText style={styles.quickTitle}>{title}</AppText>
      <AppText style={styles.quickDetail}>{detail}</AppText>
    </ScalePressable>
  );
}

function StatusBadge({ status }: { status: ReservationStatus }) {
  const config = {
    pending: { label: 'PENDING', color: colors.amber, bg: colors.amberSoft },
    confirmed: { label: 'CONFIRMED', color: colors.accent, bg: colors.accentFaint },
    declined: { label: 'DECLINED', color: colors.danger, bg: colors.dangerSoft },
    seated: { label: 'SEATED', color: colors.blue, bg: 'rgba(138,180,255,0.08)' },
  }[status];

  return (
    <View style={[styles.statusPill, { backgroundColor: config.bg }]}>
      <AppText style={[styles.statusText, { color: config.color }]}>{config.label}</AppText>
    </View>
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
  heroCard: {
    marginHorizontal: spacing.lg,
    height: 250,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  heroTop: {
    position: 'absolute',
    top: 13,
    left: 13,
    right: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    backgroundColor: 'rgba(8,8,8,0.55)',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  verifiedText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.text,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.3)',
    backgroundColor: 'rgba(8,8,8,0.55)',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  liveDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  liveText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  heroBottom: {
    position: 'absolute',
    left: 17,
    right: 17,
    bottom: 15,
  },
  heroEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 1.2,
    color: colors.accent,
    marginBottom: 4,
  },
  heroTitle: {
    color: colors.white,
  },
  heroTagline: {
    marginTop: 3,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  heroActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 13,
  },
  statRow: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 12,
  },
  metric: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 11,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  metricValue: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  metricLabel: {
    fontFamily: fonts.medium,
    fontSize: 7,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginHorizontal: spacing.lg,
    marginTop: 12,
  },
  quickTile: {
    width: '48.7%',
    flexGrow: 1,
    padding: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 3,
  },
  quickTileWide: {
    width: '100%',
  },
  quickIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  quickTitle: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  quickDetail: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.textMuted,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginTop: 28,
    marginBottom: 12,
    gap: 12,
  },
  sectionTitleWrap: {
    flex: 1,
  },
  sectionEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.4,
    color: colors.accent,
    marginBottom: 5,
  },
  sectionHint: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  sectionAction: {
    fontFamily: fonts.bold,
    fontSize: 9,
    color: colors.accent,
  },
  dayRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.lg,
    marginBottom: 12,
  },
  dayChip: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  dayChipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  dayText: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  dayCount: {
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  dayCountActive: {
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  dayCountText: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  reservationList: {
    paddingHorizontal: spacing.lg,
    gap: 9,
  },
  reservationCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    padding: 11,
    gap: 9,
  },
  reservationMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  timeBlock: {
    width: 60,
    gap: 1,
  },
  timeValue: {
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: -0.2,
    color: colors.text,
  },
  timeGuests: {
    fontFamily: fonts.medium,
    fontSize: 8,
    color: colors.textMuted,
  },
  reservationCopy: {
    flex: 1,
    gap: 2,
  },
  reservationNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  guestName: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  statusPill: {
    borderRadius: radii.pill,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  statusText: {
    fontFamily: fonts.bold,
    fontSize: 6,
    letterSpacing: 0.6,
  },
  guestNote: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  reservationActions: {
    flexDirection: 'row',
    gap: 7,
    paddingLeft: 71,
  },
  actionButton: {
    flex: 1,
  },
  reservationNote: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.lg,
    marginTop: 10,
  },
  reservationNoteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.textMuted,
  },
  offerList: {
    paddingHorizontal: spacing.lg,
    gap: 8,
  },
  offerCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    padding: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.18)',
    backgroundColor: colors.accentFaint,
  },
  offerIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offerCopy: {
    flex: 1,
    gap: 3,
  },
  offerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  offerTitle: {
    flex: 1,
    fontFamily: fonts.bold,
    fontSize: 11.5,
    color: colors.text,
  },
  offerLive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  offerLiveDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  offerLiveText: {
    fontFamily: fonts.bold,
    fontSize: 6,
    letterSpacing: 0.5,
    color: colors.accent,
  },
  offerDetail: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  emptyOffers: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  emptyOffersCopy: {
    flex: 1,
    gap: 2,
  },
  emptyOffersTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  emptyOffersText: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.textMuted,
  },
  reviewList: {
    paddingHorizontal: spacing.lg,
    gap: 8,
  },
  reviewCard: {
    padding: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    gap: 8,
  },
  reviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  reviewCopy: {
    flex: 1,
    gap: 1,
  },
  reviewName: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  reviewMeta: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  reviewRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  reviewRatingText: {
    fontFamily: fonts.extrabold,
    fontSize: 8,
    color: colors.white,
  },
  reviewText: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15.5,
    color: colors.textSecondary,
  },
  contentCard: {
    marginHorizontal: spacing.lg,
    marginTop: 28,
    paddingTop: 15,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  contentCopy: {
    paddingHorizontal: 15,
    gap: 3,
  },
  contentEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  contentText: {
    marginTop: 2,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
  contentRow: {
    gap: 7,
    padding: 15,
  },
  contentTile: {
    width: 92,
    height: 116,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  reelBadge: {
    position: 'absolute',
    left: 7,
    top: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  reelText: {
    fontFamily: fonts.extrabold,
    fontSize: 6,
    letterSpacing: 0.6,
    color: colors.white,
  },
  accountCard: {
    marginHorizontal: spacing.lg,
    marginTop: 26,
    padding: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    gap: 10,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  accountIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountCopy: {
    flex: 1,
    gap: 2,
  },
  accountLabel: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  accountMeta: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.textMuted,
  },
  accountAddress: {
    flexDirection: 'row',
    gap: 5,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  accountAddressText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
  },
  accountFacilities: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  accountFacility: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  accountFacilityText: {
    fontFamily: fonts.medium,
    fontSize: 7.5,
    color: colors.textSecondary,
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
});
