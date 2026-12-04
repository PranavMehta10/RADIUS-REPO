import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { getBusiness } from '@/data/businesses';
import { useApp } from '@/lib/AppContext';
import {
  cancelReservation,
  fetchMyReservations,
  fetchReservationSettings,
} from '@/lib/reservationApi';
import {
  canCustomerCancel,
  formatReservationDate,
  formatSlotLabel,
  isUpcomingReservation,
  statusLabel,
  type Reservation,
} from '@/lib/reservationModel';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { formatCost, formatLongDate, pluralize } from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';
import type { Booking } from '@/types';

type Tab = 'upcoming' | 'past';

function daysAway(iso: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${iso}T12:00:00`);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export default function BookingsScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth();
  const { bookings, cancelBooking, haptic, profile } = useApp();
  const { showToast } = useToast();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [live, setLive] = useState<Reservation[]>([]);
  const [liveLoading, setLiveLoading] = useState(true);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveCancelTarget, setLiveCancelTarget] = useState<Reservation | null>(null);
  const [liveCancelAllowed, setLiveCancelAllowed] = useState(true);
  const [liveCancelling, setLiveCancelling] = useState(false);

  // Reservations live in Supabase; refetch on focus so owner decisions show up here.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setLiveError(null);
      fetchMyReservations()
        .then((rows) => {
          if (alive) setLive(rows);
        })
        .catch((error: unknown) => {
          if (alive) setLiveError(error instanceof Error ? error.message : 'Could not load bookings');
        })
        .finally(() => {
          if (alive) setLiveLoading(false);
        });
      return () => {
        alive = false;
      };
    }, []),
  );

  const liveUpcoming = useMemo(
    () => live.filter((reservation) => isUpcomingReservation(reservation)),
    [live],
  );

  const liveHistory = useMemo(
    () =>
      live
        .filter((reservation) => !isUpcomingReservation(reservation))
        .sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`)),
    [live],
  );

  const upcoming = useMemo(
    () =>
      bookings
        .filter((booking) => booking.status === 'confirmed')
        .sort((a, b) => a.date.localeCompare(b.date)),
    [bookings],
  );

  const past = useMemo(
    () =>
      bookings
        .filter((booking) => booking.status !== 'confirmed')
        .sort((a, b) => b.date.localeCompare(a.date)),
    [bookings],
  );

  const liveVisible = tab === 'upcoming' ? liveUpcoming : liveHistory;
  const demoVisible = tab === 'upcoming' ? upcoming : past;
  const visibleCount = liveVisible.length + demoVisible.length;

  if (!ready) return null;

  const confirmCancel = () => {
    if (!cancelTarget) return;
    cancelBooking(cancelTarget.id);
    haptic('medium');
    showToast('Demo reservation cancelled');
    setCancelTarget(null);
  };

  const openLiveCancel = (reservation: Reservation) => {
    setLiveCancelTarget(reservation);
    setLiveCancelAllowed(true);
    fetchReservationSettings(reservation.businessId)
      .then((settings) =>
        setLiveCancelAllowed(
          canCustomerCancel(reservation, settings?.cancellationCutoffMinutes ?? 120),
        ),
      )
      .catch(() => setLiveCancelAllowed(true));
  };

  const confirmLiveCancel = () => {
    if (!liveCancelTarget) return;
    const target = liveCancelTarget;
    setLiveCancelling(true);
    cancelReservation(target.id)
      .then(() => {
        haptic('medium');
        showToast('Reservation cancelled');
        setLive((current) =>
          current.map((reservation) =>
            reservation.id === target.id ? { ...reservation, status: 'cancelled' } : reservation,
          ),
        );
        setLiveCancelTarget(null);
      })
      .catch((error: unknown) =>
        showToast(error instanceof Error ? error.message : 'Could not cancel this reservation'),
      )
      .finally(() => setLiveCancelling(false));
  };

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
          <AppText variant="title">Bookings</AppText>
          <AppText style={styles.headerHint}>
            {liveUpcoming.length + upcoming.length} upcoming · {liveHistory.length + past.length} in
            history
          </AppText>
        </View>
        <IconButton
          icon="search-outline"
          size={40}
          variant="glass"
          accessibilityLabel="Find a table"
          onPress={() => router.push('/search')}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR TABLE</AppText>
          <SerifText size={35} lineHeight={38}>
            Plans worth{'\n'}
            <SerifText size={35} italic color={colors.accent}>
              keeping.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Your live RADIUS reservations, with the restaurant’s own confirmations, alongside any
            sample bookings saved on this device.
          </AppText>
        </View>

        <View style={styles.tabRow}>
          <TabButton
            label="Upcoming"
            count={liveUpcoming.length + upcoming.length}
            active={tab === 'upcoming'}
            onPress={() => setTab('upcoming')}
          />
          <TabButton
            label="History"
            count={liveHistory.length + past.length}
            active={tab === 'past'}
            onPress={() => setTab('past')}
          />
        </View>

        {liveLoading && liveVisible.length === 0 && demoVisible.length === 0 ? (
          <View style={styles.list}>
            <Skeleton height={168} borderRadius={radii.lg} />
            <Skeleton height={168} borderRadius={radii.lg} />
          </View>
        ) : liveError ? (
          <View style={styles.liveError}>
            <Ionicons name="cloud-offline-outline" size={15} color={colors.textMuted} />
            <AppText style={styles.liveErrorText}>
              Live reservations could not load. {liveError}
            </AppText>
          </View>
        ) : null}

        {visibleCount > 0 ? (
          <View style={styles.list}>
            {liveVisible.map((reservation) => (
              <LiveReservationCard
                key={reservation.id}
                reservation={reservation}
                onCancel={() => openLiveCancel(reservation)}
              />
            ))}
            {demoVisible.map((booking) => (
              <BookingCard
                key={booking.id}
                booking={booking}
                upcoming={tab === 'upcoming'}
                onCancel={() => setCancelTarget(booking)}
              />
            ))}
          </View>
        ) : (

          <EmptyState
            icon={tab === 'upcoming' ? 'calendar-outline' : 'time-outline'}
            title={tab === 'upcoming' ? 'No plans on the calendar' : 'No history yet'}
            message={
              tab === 'upcoming'
                ? 'Find a restaurant worth planning around and request a table in a few taps.'
                : 'Completed, cancelled and declined reservations will appear here.'
            }
            actionLabel={tab === 'upcoming' ? 'Find a table' : undefined}
            onAction={tab === 'upcoming' ? () => router.push('/search') : undefined}
          />
        )}

        {tab === 'upcoming' && visibleCount > 0 ? (
          <View style={styles.tip}>
            <View style={styles.tipIcon}>
              <Ionicons name="notifications-outline" size={16} color={colors.accent} />
            </View>
            <View style={styles.tipCopy}>
              <AppText style={styles.tipTitle}>Reminders are switched on</AppText>
              <AppText style={styles.tipText}>
                In a live build, {profile.name.split(' ')[0]} would get a nudge before the table. Here
                the reminder is a demonstration.
              </AppText>
            </View>
            <IconButton
              icon="arrow-forward"
              size={34}
              iconSize={15}
              variant="dark"
              accessibilityLabel="Notification settings"
              onPress={() => router.push('/settings')}
            />
          </View>
        ) : null}

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Live reservations are held by the restaurant — no deposit is taken by RADIUS, and you
            order and pay at the table. Sample bookings are stored only on this device.
          </AppText>
        </View>
      </ScrollView>

      <BottomSheet
        visible={Boolean(liveCancelTarget)}
        onClose={() => setLiveCancelTarget(null)}
        title="Cancel this reservation?"
        subtitle="The restaurant is notified and the table is released straight away.">
        {liveCancelTarget ? (
          <View style={styles.cancelSheet}>
            <View style={styles.cancelSummary}>
              <View style={styles.cancelRow}>
                <AppText style={styles.cancelLabel}>PLACE</AppText>
                <AppText style={styles.cancelValue}>{liveCancelTarget.businessName}</AppText>
              </View>
              <View style={styles.cancelRow}>
                <AppText style={styles.cancelLabel}>WHEN</AppText>
                <AppText style={styles.cancelValue}>
                  {formatReservationDate(liveCancelTarget.date)} ·{' '}
                  {formatSlotLabel(liveCancelTarget.time)}
                </AppText>
              </View>
              <View style={styles.cancelRow}>
                <AppText style={styles.cancelLabel}>GUESTS</AppText>
                <AppText style={styles.cancelValue}>
                  {pluralize(liveCancelTarget.partySize, 'guest')} · {liveCancelTarget.reference}
                </AppText>
              </View>
            </View>
            <Button
              label="Keep my table"
              variant="secondary"
              fullWidth
              onPress={() => setLiveCancelTarget(null)}
            />
            <Button
              label="Cancel reservation"
              variant="danger"
              icon="close-circle-outline"
              fullWidth
              loading={liveCancelling}
              disabled={!liveCancelAllowed}
              onPress={confirmLiveCancel}
            />
            <AppText style={styles.cancelNote}>
              {liveCancelAllowed
                ? 'No deposit is held, so there is nothing to refund. You can book again from the restaurant page.'
                : 'This restaurant asks for cancellations earlier than this. Call them directly to release the table.'}
            </AppText>
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel this reservation?"
        subtitle="This only affects the sample booking on your device.">
        {cancelTarget ? (
          <View style={styles.cancelSheet}>
            <View style={styles.cancelSummary}>
              <View style={styles.cancelRow}>
                <AppText style={styles.cancelLabel}>PLACE</AppText>
                <AppText style={styles.cancelValue}>{cancelTarget.businessName}</AppText>
              </View>
              <View style={styles.cancelRow}>
                <AppText style={styles.cancelLabel}>WHEN</AppText>
                <AppText style={styles.cancelValue}>
                  {formatLongDate(cancelTarget.date)} · {cancelTarget.time}
                </AppText>
              </View>
              <View style={styles.cancelRow}>
                <AppText style={styles.cancelLabel}>GUESTS</AppText>
                <AppText style={styles.cancelValue}>
                  {pluralize(cancelTarget.guests, 'guest')} · {cancelTarget.code}
                </AppText>
              </View>
            </View>
            <Button
              label="Keep my table"
              variant="secondary"
              fullWidth
              onPress={() => setCancelTarget(null)}
            />
            <Button
              label="Cancel reservation"
              variant="danger"
              icon="close-circle-outline"
              fullWidth
              onPress={confirmCancel}
            />
            <AppText style={styles.cancelNote}>
              Cancelling moves this reservation to your history. It can be booked again from the
              business profile.
            </AppText>
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}

function LiveReservationCard({
  reservation,
  onCancel,
}: {
  reservation: Reservation;
  onCancel: () => void;
}) {
  const upcoming = isUpcomingReservation(reservation);
  const closed =
    reservation.status === 'cancelled' ||
    reservation.status === 'declined' ||
    reservation.status === 'no_show';

  return (
    <View style={[styles.card, !upcoming && styles.cardPast]}>
      <View style={styles.cardBody}>
        <View style={styles.liveTop}>
          <View style={[styles.statusPill, closed && styles.statusCancelled]}>
            <View style={[styles.statusDot, closed && { backgroundColor: colors.textMuted }]} />
            <AppText style={[styles.statusText, closed && { color: colors.textSecondary }]}>
              {statusLabel(reservation.status)}
            </AppText>
          </View>
          <View style={styles.codePill}>
            <AppText style={styles.codeText}>{reservation.reference}</AppText>
          </View>
        </View>
        <AppText style={styles.cardDate}>{formatReservationDate(reservation.date).toUpperCase()}</AppText>
        <SerifText size={26} style={styles.cardName}>
          {reservation.businessName}
        </SerifText>
        <View style={styles.cardStats}>
          <CardStat icon="time-outline" label={formatSlotLabel(reservation.time)} />
          <View style={styles.cardDivider} />
          <CardStat icon="people-outline" label={pluralize(reservation.partySize, 'guest')} />
          {reservation.occasion ? (
            <>
              <View style={styles.cardDivider} />
              <CardStat icon="sparkles-outline" label={reservation.occasion} />
            </>
          ) : null}
        </View>

        {reservation.reviewNote ? (
          <View style={styles.noteRow}>
            <Ionicons name="chatbox-ellipses-outline" size={12} color={colors.textMuted} />
            <AppText style={styles.noteText} numberOfLines={2}>
              {reservation.reviewNote}
            </AppText>
          </View>
        ) : null}

        <View style={styles.cardActions}>
          <Button
            label="View place"
            variant="secondary"
            size="sm"
            onPress={() =>
              router.push({ pathname: '/business/[id]', params: { id: reservation.businessId } })
            }
            style={styles.cardAction}
          />
          {upcoming ? (
            <Button
              label="Cancel"
              variant="danger"
              size="sm"
              onPress={onCancel}
              style={styles.cardAction}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

function TabButton({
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
      style={[styles.tab, active && styles.tabActive]}>
      <AppText style={[styles.tabText, active && { color: colors.ink }]}>{label}</AppText>
      <View style={[styles.tabBadge, active && styles.tabBadgeActive]}>
        <AppText style={[styles.tabBadgeText, active && { color: colors.ink }]}>{count}</AppText>
      </View>
    </Pressable>
  );
}

function BookingCard({
  booking,
  upcoming,
  onCancel,
}: {
  booking: Booking;
  upcoming: boolean;
  onCancel: () => void;
}) {
  const business = getBusiness(booking.businessId);
  const away = daysAway(booking.date);
  const statusLabel =
    booking.status === 'confirmed'
      ? away < 0
        ? 'PAST · DEMO'
        : away === 0
          ? 'TODAY · DEMO'
          : `IN ${away} ${away === 1 ? 'DAY' : 'DAYS'} · DEMO`
      : booking.status === 'cancelled'
        ? 'CANCELLED · DEMO'
        : 'COMPLETED · DEMO';

  return (
    <View style={[styles.card, !upcoming && styles.cardPast]}>
      <View style={styles.cardMedia}>
        {business ? (
          <Image source={business.cover} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : null}
        <LinearGradient
          colors={['rgba(8,8,8,0)', 'rgba(6,4,5,0.9)']}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.cardMediaTop}>
          <View
            style={[
              styles.statusPill,
              booking.status === 'cancelled' && styles.statusCancelled,
              booking.status === 'completed' && styles.statusCompleted,
            ]}>
            <View
              style={[
                styles.statusDot,
                booking.status !== 'confirmed' && { backgroundColor: colors.textMuted },
              ]}
            />
            <AppText
              style={[
                styles.statusText,
                booking.status !== 'confirmed' && { color: colors.textSecondary },
              ]}>
              {statusLabel}
            </AppText>
          </View>
          <View style={styles.codePill}>
            <AppText style={styles.codeText}>{booking.code}</AppText>
          </View>
        </View>
        <View style={styles.cardMediaCopy}>
          <AppText style={styles.cardDate}>{booking.dateLabel.toUpperCase()}</AppText>
          <SerifText size={26} style={styles.cardName}>
            {booking.businessName}
          </SerifText>
          <AppText style={styles.cardAddress}>
            {business ? `${business.neighborhood}, ${business.city}` : 'Sample venue'}
          </AppText>
        </View>
      </View>

      <View style={styles.cardBody}>
        <View style={styles.cardStats}>
          <CardStat icon="time-outline" label={booking.time} />
          <View style={styles.cardDivider} />
          <CardStat icon="people-outline" label={pluralize(booking.guests, 'guest')} />
          <View style={styles.cardDivider} />
          <CardStat icon="sparkles-outline" label={booking.occasion || 'Table'} />
        </View>

        {booking.notes ? (
          <View style={styles.noteRow}>
            <Ionicons name="chatbox-ellipses-outline" size={12} color={colors.textMuted} />
            <AppText style={styles.noteText} numberOfLines={2}>
              {booking.notes}
            </AppText>
          </View>
        ) : null}

        {booking.payment ? (
          <View style={styles.paymentRow}>
            <Ionicons
              name={booking.payment.status === 'refunded' ? 'arrow-undo-outline' : 'card-outline'}
              size={13}
              color={booking.payment.status === 'refunded' ? colors.textSecondary : colors.amber}
            />
            <AppText style={styles.paymentText}>
              {booking.payment.status === 'refunded'
                ? `Deposit refunded · ${formatCost(booking.payment.amount)} · ${booking.payment.reference}`
                : `Deposit paid · ${formatCost(booking.payment.amount)} · ${booking.payment.reference}`}
            </AppText>
          </View>
        ) : null}

        <View style={styles.cardActions}>
          {business ? (
            <Button
              label="View place"
              variant="secondary"
              size="sm"
              onPress={() =>
                router.push({ pathname: '/business/[id]', params: { id: business.id } })
              }
              style={styles.cardAction}
            />
          ) : null}
          {upcoming ? (
            <Button
              label="Cancel"
              variant="danger"
              size="sm"
              onPress={onCancel}
              style={styles.cardAction}
            />
          ) : business ? (
            <Button
              label="Book again"
              icon="arrow-forward"
              size="sm"
              onPress={() =>
                router.push({ pathname: '/book/[id]', params: { id: business.id } })
              }
              style={styles.cardAction}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

function CardStat({
  icon,
  label,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
}) {
  return (
    <View style={styles.cardStat}>
      <Ionicons name={icon} size={13} color={colors.textMuted} />
      <AppText style={styles.cardStatText}>{label}</AppText>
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
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: spacing.lg,
    marginTop: 22,
  },
  tab: {
    flex: 1,
    height: 44,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  tabActive: {
    backgroundColor: colors.white,
    borderColor: colors.white,
  },
  tabText: {
    fontFamily: fonts.bold,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  tabBadge: {
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeActive: {
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  tabBadgeText: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingTop: 16,
    gap: 12,
  },
  card: {
    borderRadius: radii.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardPast: {
    opacity: 0.94,
  },
  cardMedia: {
    height: 178,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  cardMediaTop: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.32)',
    backgroundColor: 'rgba(8,8,8,0.55)',
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  statusCancelled: {
    borderColor: 'rgba(255,255,255,0.16)',
  },
  statusCompleted: {
    borderColor: 'rgba(255,255,255,0.16)',
  },
  statusDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  statusText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  codePill: {
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: 'rgba(8,8,8,0.55)',
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  codeText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.7,
    color: colors.textSecondary,
  },
  cardMediaCopy: {
    position: 'absolute',
    left: 15,
    right: 15,
    bottom: 13,
  },
  cardDate: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.2,
    color: colors.accent,
    marginBottom: 3,
  },
  cardName: {
    color: colors.white,
  },
  cardAddress: {
    marginTop: 2,
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textSecondary,
  },
  cardBody: {
    padding: 13,
    gap: 12,
  },
  cardStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  cardStat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  cardStatText: {
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    color: colors.textSecondary,
  },
  cardDivider: {
    width: 1,
    height: 12,
    backgroundColor: colors.border,
  },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    padding: 9,
    borderRadius: 10,
    backgroundColor: colors.surfaceSoft,
  },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  paymentText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textSecondary,
  },
  noteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
  },
  cardAction: {
    flex: 1,
  },
  tip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginHorizontal: spacing.lg,
    marginTop: 22,
    padding: 13,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.2)',
    backgroundColor: colors.accentFaint,
  },
  tipIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipCopy: {
    flex: 1,
    gap: 2,
  },
  tipTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  tipText: {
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
  cancelSheet: {
    gap: 9,
  },
  cancelSummary: {
    gap: 10,
    padding: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    marginBottom: 6,
  },
  cancelRow: {
    gap: 3,
  },
  cancelLabel: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.textMuted,
  },
  cancelValue: {
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 16,
    color: colors.text,
  },
  cancelNote: {
    marginTop: 2,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
    textAlign: 'center',
  },
  liveTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  liveError: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  liveErrorText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    color: colors.textSecondary,
  },
});
