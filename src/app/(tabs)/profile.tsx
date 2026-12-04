import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BusinessCard } from '@/components/business/BusinessCard';
import { AppText, SerifText } from '@/components/ui/AppText';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { Button, IconButton } from '@/components/ui/Button';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useToast } from '@/components/ui/Toast';
import { Wordmark } from '@/components/ui/Wordmark';
import type { Business } from '@/types';
import { listPublishedBusinesses } from '@/lib/businessApi';
import { DEMO_ORDERS } from '@/data/account';
import { getBusiness } from '@/data/businesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import type { TicketOrder } from '@/lib/eventModel';
import { useApp } from '@/lib/AppContext';
import { fetchMyTicketOrders } from '@/lib/eventApi';
import { formatBookingDate } from '@/lib/utils';
import { colors, fonts, layout, radii, shadows, spacing } from '@/theme';

export default function ProfileScreen() {

  // Hooks must be called in the same order on every render.
  const ready = useRequireAuth('/me/tickets');
  const [orders, setOrders] = useState<TicketOrder[]>([]);

  const insets = useSafeAreaInsets();
  const {
    authReady,
    profileReady,
    isAuthenticated,
    profile,
    savedBusinessIds,
    bookings,
    reviews,
    businessAccount,
    signOut,
  } = useApp();
  const { showToast } = useToast();
  const [businesses, setBusinesses] = useState<Business[]>([]);

  useEffect(() => {
    listPublishedBusinesses().then(setBusinesses).catch(() => setBusinesses([]));
  }, []);

  useEffect(() => {
    // Ticket orders only ever render for a signed-in customer, so there is
    // nothing to clear here — they are simply refetched on the next sign-in.
    if (!isAuthenticated) return;
    let active = true;
    fetchMyTicketOrders()
      .then((next) => {
        if (active) setOrders(next);
      })
      .catch(() => {
        if (active) setOrders([]);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  if (!authReady || !profileReady) {
    return (
      <View style={[styles.root, styles.authLoading]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (!isAuthenticated) {
    return <GuestProfile topInset={Math.max(insets.top, 14) + 4} />;
  }
  const upcoming = bookings.filter((booking) => booking.status === 'confirmed');
  const nextBooking = upcoming[0];
  // Live listings and bundled demo listings share the same saved/booking ids.
  const nextBusiness = nextBooking
    ? (businesses.find((b) => b.id === nextBooking.businessId) ?? getBusiness(nextBooking.businessId))
    : undefined;
  const savedBusinesses = savedBusinessIds
    .map((savedId) => businesses.find((business) => business.id === savedId) ?? getBusiness(savedId))
    .filter((business): business is Business => Boolean(business));
  const myReviews = reviews.filter((review) => review.authorName === profile.name);
  const progress = Math.min(1, profile.points / profile.nextTierPoints);

  const signOutNow = async () => {
    const result = await signOut();
    showToast(result.ok ? 'Signed out' : result.message ?? 'Signed out on this device');
  };

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: Math.max(insets.top, 14) + 4,
          paddingBottom: layout.tabBarContentInset + 24,
        }}>
        <View style={styles.topBar}>
          <Wordmark size="sm" />
          <View style={styles.topActions}>
            <IconButton
              icon="create-outline"
              size={38}
              variant="glass"
              iconSize={16}
              accessibilityLabel="Edit profile"
              onPress={() => router.push('/me/edit-profile')}
            />
            <IconButton
              icon="settings-outline"
              size={38}
              variant="glass"
              iconSize={18}
              accessibilityLabel="Settings"
              onPress={() => router.push('/settings')}
            />
          </View>
        </View>

        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR RADIUS</AppText>
          <SerifText size={38} lineHeight={41}>
            Good to see you,{'\n'}
            <SerifText size={38} italic color={colors.accent}>
              {profile.name.split(' ')[0]}.
            </SerifText>
          </SerifText>
        </View>

        <View style={styles.identityCard}>
          <View style={styles.identityRow}>
            <ProfileAvatar size={64} ring />
            <View style={styles.identityCopy}>
              <AppText style={styles.name}>{profile.name}</AppText>
              <AppText style={styles.meta}>
                {profile.city} · Member since {profile.memberSince}
              </AppText>
              <View style={styles.tierPill}>
                <Ionicons name="sparkles" size={10} color={colors.white} />
                <AppText style={styles.tierText}>{profile.tier.toUpperCase()}</AppText>
              </View>
            </View>
          </View>
          <View style={styles.progressBlock}>
            <View style={styles.progressCopy}>
              <AppText style={styles.progressLabel}>{profile.points} points</AppText>
              <AppText style={styles.progressHint}>
                {profile.nextTierPoints - profile.points} to the next tier
              </AppText>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
            </View>
          </View>
        </View>

        <View style={styles.stats}>
          <Stat
            icon="bookmark-outline"
            value={savedBusinessIds.length}
            label="Saved"
            onPress={() => router.push('/me/saved')}
          />
          <Stat
            icon="calendar-outline"
            value={upcoming.length}
            label="Upcoming"
            onPress={() => router.push('/me/bookings')}
          />
          <Stat
            icon="videocam-outline"
            value={myReviews.length}
            label="Reviews"
            onPress={() => router.push('/me/reviews')}
          />
          <Stat
            icon="ticket-outline"
            value={orders.length}
            label="Tickets"
            onPress={() => router.push('/me/tickets')}
          />
          <Stat
            icon="bag-handle-outline"
            value={DEMO_ORDERS.length}
            label="Orders"
            onPress={() => router.push('/me/orders')}
          />
        </View>

        {nextBooking ? (
          <View style={styles.section}>
            <SectionHeader
              eyebrow="On the calendar"
              title="Your next table"
              actionLabel="All bookings"
              onAction={() => router.push('/me/bookings')}
            />
            <ScalePressable
              onPress={() => router.push('/me/bookings')}
              scaleTo={0.988}
              style={styles.bookingCard}>
              <Image
                source={nextBusiness?.cover}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
              />
              <LinearGradient
                colors={['rgba(8,8,8,0.08)', 'rgba(6,4,5,0.94)']}
                locations={[0.15, 0.9]}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.bookingTop}>
                <View style={styles.bookingStatus}>
                  <View style={styles.liveDot} />
                  <AppText style={styles.bookingStatusText}>CONFIRMED · DEMO</AppText>
                </View>
                <View style={styles.bookingCode}>
                  <AppText style={styles.bookingCodeText}>{nextBooking.code}</AppText>
                </View>
              </View>
              <View style={styles.bookingContent}>
                <AppText style={styles.bookingDate}>
                  {formatBookingDate(nextBooking.date).toUpperCase()} · {nextBooking.time}
                </AppText>
                <SerifText size={31} style={styles.bookingName}>
                  {nextBooking.businessName}
                </SerifText>
                <View style={styles.bookingMetaRow}>
                  <Ionicons name="people-outline" size={13} color={colors.textSecondary} />
                  <AppText style={styles.bookingMeta}>{nextBooking.guests} guests</AppText>
                  <View style={styles.metaDot} />
                  <AppText style={styles.bookingMeta}>{nextBooking.occasion || 'Table for two'}</AppText>
                </View>
                <View style={styles.bookingFooter}>
                  <AppText style={styles.bookingHint}>Tap to manage or cancel</AppText>
                  <View style={styles.bookingArrow}>
                    <Ionicons name="arrow-forward" size={13} color={colors.white} />
                  </View>
                </View>
              </View>
            </ScalePressable>
          </View>
        ) : (
          <View style={styles.section}>
            <SectionHeader eyebrow="On the calendar" title="Your next table" />
            <View style={styles.blankCard}>
              <Ionicons name="calendar-outline" size={20} color={colors.accent} />
              <View style={styles.blankCopy}>
                <AppText style={styles.blankTitle}>No table booked yet</AppText>
                <AppText style={styles.blankText}>
                  Find a room worth planning around and reserve it in a few taps.
                </AppText>
              </View>
              <Button label="Explore" size="sm" onPress={() => router.push('/search')} />
            </View>
          </View>
        )}

        <View style={styles.section}>
          <SectionHeader
            eyebrow="Kept for later"
            title="Saved places"
            actionLabel="See all"
            onAction={() => router.push('/me/saved')}
          />
          {savedBusinesses.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.savedRow}>
              {savedBusinesses.slice(0, 5).map((business) => (
                <BusinessCard key={business.id} business={business} variant="poster" width={208} />
              ))}
            </ScrollView>
          ) : (
            <View style={styles.blankCard}>
              <Ionicons name="bookmark-outline" size={20} color={colors.accent} />
              <View style={styles.blankCopy}>
                <AppText style={styles.blankTitle}>Nothing saved yet</AppText>
                <AppText style={styles.blankText}>
                  Keep the places you love in one short list.
                </AppText>
              </View>
              <Button label="Browse" size="sm" onPress={() => router.push('/search')} />
            </View>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeader eyebrow="For business owners" title="Your business" />
          <ScalePressable
            onPress={() => router.push('/business/manage')}
            scaleTo={0.988}
            style={styles.businessCard}
            accessibilityRole="button"
            accessibilityLabel="Open business dashboard">
            <Image source={businessAccount.cover} style={styles.businessImage} contentFit="cover" />
            <View style={styles.businessCopy}>
              <AppText style={styles.businessEyebrow}>BUSINESS ACCOUNT</AppText>
              <AppText style={styles.businessName}>{businessAccount.name}</AppText>
              <AppText style={styles.businessMeta}>
                {businessAccount.category} · {businessAccount.cuisine}
              </AppText>
              <View style={styles.businessStats}>
                <View style={styles.businessStat}>
                  <AppText style={styles.businessStatValue}>1.2k</AppText>
                  <AppText style={styles.businessStatLabel}>VIEWS</AppText>
                </View>
                <View style={styles.businessStat}>
                  <AppText style={styles.businessStatValue}>248</AppText>
                  <AppText style={styles.businessStatLabel}>SAVES</AppText>
                </View>
                <View style={styles.businessStat}>
                  <AppText style={styles.businessStatValue}>32</AppText>
                  <AppText style={styles.businessStatLabel}>BOOKINGS</AppText>
                </View>
              </View>
            </View>
            <View style={styles.businessArrow}>
              <Ionicons name="arrow-forward" size={15} color={colors.white} />
            </View>
          </ScalePressable>
        </View>

        <View style={styles.section}>
          <SectionHeader eyebrow="Your account" title="Preferences & more" />
          <View style={styles.menuCard}>
            <MenuRow
              icon="notifications-outline"
              label="Notifications"
              hint="Offers, reminders and new places"
              onPress={() => router.push('/notifications')}
            />
            <MenuRow
              icon="options-outline"
              label="Settings"
              hint="Profile, privacy and preferences"
              onPress={() => router.push('/settings')}
            />
            <MenuRow
              icon="gift-outline"
              label="Rewards"
              hint={`${profile.points} points · ${profile.tier}`}
              onPress={() => router.push('/me/rewards')}
            />
            <MenuRow
              icon="help-circle-outline"
              label="Help & feedback"
              hint="How this demo works"
              onPress={() => showToast('This is a demonstration app — support is simulated')}
            />
            <MenuRow
              icon="log-out-outline"
              label="Sign out"
              hint="Sign out of the demo account"
              danger
              last
              onPress={signOutNow}
            />
          </View>
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Sample account. Bookings, points, reviews and business insights are stored locally for
            demonstration and are not connected to a live service.
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

function GuestProfile({ topInset }: { topInset: number }) {
  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: topInset,
          paddingBottom: layout.tabBarContentInset + 24,
        }}>
        <View style={styles.topBar}>
          <Wordmark size="sm" />
          <View style={styles.topActions}>
            <IconButton
              icon="create-outline"
              size={38}
              variant="glass"
              iconSize={16}
              accessibilityLabel="Edit profile"
              onPress={() => router.push('/me/edit-profile')}
            />
            <IconButton
              icon="settings-outline"
              size={38}
              variant="glass"
              iconSize={18}
              accessibilityLabel="Settings"
              onPress={() => router.push('/settings')}
            />
          </View>
        </View>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR RADIUS</AppText>
          <SerifText size={40} lineHeight={43}>
            Your city,{'\n'}
            <SerifText size={40} italic color={colors.accent}>
              remembered.
            </SerifText>
          </SerifText>
        </View>
        <View style={styles.guestCard}>
          <View style={styles.guestIcon}>
            <Ionicons name="person-outline" size={24} color={colors.accent} />
          </View>
          <SerifText size={27} style={styles.guestTitle}>
            Sign in to make it yours
          </SerifText>
          <AppText style={styles.guestText}>
            Save the places you love, keep your bookings together and share verified reviews with
            your local radius.
          </AppText>
          <Button
            label="Sign in or create account"
            icon="arrow-forward"
            fullWidth
            onPress={() => router.push('/auth')}
            style={styles.guestButton}
          />
        </View>
        <View style={styles.guestBenefits}>
          {[
            ['bookmark-outline', 'Save places', 'Build a list of rooms worth returning to.'],
            ['calendar-outline', 'Keep your plans', 'Every table, ticket and workshop in one place.'],
            ['videocam-outline', 'Review your visits', 'Share photos and reels from places you have been.'],
          ].map(([icon, title, text]) => (
            <View key={title} style={styles.benefitRow}>
              <View style={styles.benefitIcon}>
                <Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={18} color={colors.text} />
              </View>
              <View style={styles.benefitCopy}>
                <AppText style={styles.benefitTitle}>{title}</AppText>
                <AppText style={styles.benefitText}>{text}</AppText>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function Stat({
  icon,
  value,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  value: number;
  label: string;
  onPress: () => void;
}) {
  return (
    <ScalePressable
      onPress={onPress}
      scaleTo={0.95}
      style={styles.stat}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}>
      <Ionicons name={icon} size={17} color={colors.textSecondary} />
      <AppText style={styles.statValue}>{value}</AppText>
      <AppText style={styles.statLabel}>{label}</AppText>
    </ScalePressable>
  );
}

function MenuRow({
  icon,
  label,
  hint,
  onPress,
  danger = false,
  last = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint: string;
  onPress: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  return (
    <ScalePressable
      onPress={onPress}
      scaleTo={0.99}
      style={[styles.menuRow, !last && styles.menuRowBorder]}
      accessibilityRole="button">
      <View style={[styles.menuIcon, danger && styles.menuIconDanger]}>
        <Ionicons name={icon} size={17} color={danger ? colors.danger : colors.textSecondary} />
      </View>
      <View style={styles.menuCopy}>
        <AppText style={[styles.menuLabel, danger && { color: colors.danger }]}>{label}</AppText>
        <AppText style={styles.menuHint}>{hint}</AppText>
      </View>
      <Ionicons name="chevron-forward" size={15} color={colors.textMuted} />
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  authLoading: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  hero: {
    paddingHorizontal: spacing.lg,
    paddingTop: 26,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.7,
    color: colors.accent,
    marginBottom: 12,
  },
  identityCard: {
    marginHorizontal: spacing.lg,
    marginTop: 22,
    padding: 18,
    borderRadius: radii.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 18,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  identityCopy: {
    flex: 1,
    gap: 3,
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
    letterSpacing: -0.3,
  },
  meta: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    color: colors.textMuted,
  },
  tierPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: 5,
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  tierText: {
    fontFamily: fonts.extrabold,
    fontSize: 7,
    letterSpacing: 0.8,
    color: colors.white,
  },
  progressBlock: {
    gap: 8,
  },
  progressCopy: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressLabel: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    color: colors.text,
  },
  progressHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.textMuted,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  stats: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: spacing.lg,
    marginTop: 12,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 14,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statValue: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  statLabel: {
    fontFamily: fonts.medium,
    fontSize: 8,
    letterSpacing: 0.6,
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  section: {
    marginTop: 30,
    gap: 13,
  },
  bookingCard: {
    marginHorizontal: spacing.lg,
    height: 250,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  bookingTop: {
    position: 'absolute',
    top: 13,
    left: 13,
    right: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bookingStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(8,8,8,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.3)',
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
  bookingStatusText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.accent,
  },
  bookingCode: {
    backgroundColor: 'rgba(8,8,8,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  bookingCodeText: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 0.9,
    color: colors.textSecondary,
  },
  bookingContent: {
    position: 'absolute',
    left: 18,
    right: 18,
    bottom: 16,
  },
  bookingDate: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.2,
    color: colors.accent,
    marginBottom: 4,
  },
  bookingName: {
    color: colors.white,
  },
  bookingMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
  },
  bookingMeta: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.textSecondary,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.textMuted,
  },
  bookingFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  bookingHint: {
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
  bookingArrow: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blankCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: spacing.lg,
    padding: 15,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  blankCopy: {
    flex: 1,
    gap: 3,
  },
  blankTitle: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  blankText: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  savedRow: {
    gap: 11,
    paddingHorizontal: spacing.lg,
  },
  businessCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    marginHorizontal: spacing.lg,
    padding: 11,
    borderRadius: radii.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.18)',
    ...shadows.card,
  },
  businessImage: {
    width: 78,
    height: 102,
    borderRadius: radii.md,
  },
  businessCopy: {
    flex: 1,
    gap: 2,
  },
  businessEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1.1,
    color: colors.accent,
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
  businessStats: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 7,
  },
  businessStat: {
    gap: 1,
  },
  businessStatValue: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.text,
  },
  businessStatLabel: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.7,
    color: colors.textMuted,
  },
  businessArrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuCard: {
    marginHorizontal: spacing.lg,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  menuRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  menuIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuIconDanger: {
    backgroundColor: colors.dangerSoft,
  },
  menuCopy: {
    flex: 1,
    gap: 2,
  },
  menuLabel: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.text,
  },
  menuHint: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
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
    fontSize: 10,
    lineHeight: 15,
    color: colors.textMuted,
  },
  guestCard: {
    marginHorizontal: spacing.lg,
    marginTop: 24,
    padding: 24,
    borderRadius: radii.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  guestIcon: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  guestTitle: {
    color: colors.text,
  },
  guestText: {
    marginTop: 8,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  guestButton: {
    marginTop: 20,
  },
  guestBenefits: {
    marginHorizontal: spacing.lg,
    marginTop: 26,
    gap: 16,
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  benefitIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  benefitCopy: {
    flex: 1,
    gap: 2,
  },
  benefitTitle: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.text,
  },
  benefitText: {
    fontFamily: fonts.regular,
    fontSize: 10,
    color: colors.textMuted,
  },
});
