import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useToast } from '@/components/ui/Toast';
import { eventStatusLabel, formatEventDate, formatMoney, type EventSummary } from '@/lib/eventModel';
import { listManagedEvents } from '@/lib/eventApi';
import {
  fetchBusinessReservations,
  reviewReservation,
  updateReservationStatus,
} from '@/lib/reservationApi';
import {
  formatSlotLabel,
  statusLabel,
  type Reservation,
  type ReservationStatus,
} from '@/lib/reservationModel';
import { useApp } from '@/lib/AppContext';
import { useMyBusinesses } from '@/lib/useBusinesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { costForTwoLabel, EMPTY_COVER, type ManagedBusiness } from '@/lib/businessModel';
import { composeAddress } from '@/lib/businessModel';
import { colors, fonts, radii, shadows, spacing } from '@/theme';

type LoadState = 'loading' | 'ready' | 'error';

function dateLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return date;
  return new Date(year, month - 1, day).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function todayIso(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export default function BusinessManageScreen() {
  const insets = useSafeAreaInsets();
  // Reservations are guest data for the venue; only a signed-in account may
  // open the dashboard (it is also linked from the signed-in profile).
  const { ready } = useRequireAuth('/business/manage');
  const { haptic } = useApp();
  const { showToast } = useToast();
  const { status: businessesStatus, businesses, error: businessesError, reload } = useMyBusinesses();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const business =
    businesses.find((venue) => venue.id === selectedId) ?? businesses[0] ?? null;
  const businessId = business?.id ?? null;

  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Reloads on every focus, not just on mount: approve/decline/seat happen in
  // the reservations screen, so returning here must show the new counts.
  // State changes happen only inside promise callbacks, so this never sets
  // state synchronously.
  useFocusEffect(
    useCallback(() => {
    if (!businessId) return undefined;
    let alive = true;
    Promise.all([fetchBusinessReservations(businessId), listManagedEvents(businessId)])
      .then(([rows, eventRows]) => {
        if (!alive) return;
        setReservations(rows);
        setEvents(eventRows);
        setError(null);
        setState('ready');
      })
      .catch((loadError: unknown) => {
        if (!alive) return;
        setError(loadError instanceof Error ? loadError.message : 'Could not load your dashboard.');
        setState('error');
      });
    return () => {
      alive = false;
    };
    }, [businessId]),
  );

  const reloadData = useCallback(async () => {
    if (!businessId) return [];
    const [rows, eventRows] = await Promise.all([
      fetchBusinessReservations(businessId),
      listManagedEvents(businessId),
    ]);
    setReservations(rows);
    setEvents(eventRows);
    setError(null);
    setState('ready');
    return rows;
  }, [businessId]);

  const refresh = useCallback(async () => {
    if (!businessId) return;
    setRefreshing(true);
    try {
      await reloadData();
    } catch (loadError) {
      showToast(loadError instanceof Error ? loadError.message : 'Could not refresh');
    } finally {
      setRefreshing(false);
    }
  }, [businessId, reloadData, showToast]);

  const act = useCallback(
    async (reservation: Reservation, action: 'confirm' | 'decline' | 'seated') => {
      setBusyId(reservation.id);
      try {
        if (action === 'seated') {
          await updateReservationStatus(reservation.id, 'seated');
        } else {
          await reviewReservation(reservation.id, action === 'confirm' ? 'confirmed' : 'declined');
        }
        haptic('success');
        showToast(
          action === 'confirm'
            ? `${reservation.contactName} confirmed`
            : action === 'decline'
              ? 'Request declined'
              : `${reservation.contactName} marked as seated`,
          action === 'decline' ? undefined : 'success',
        );
        await reloadData();
      } catch (actError) {
        showToast(actError instanceof Error ? actError.message : 'Could not update the booking');
      } finally {
        setBusyId(null);
      }
    },
    [haptic, reloadData, showToast],
  );

  const pending = useMemo(
    () =>
      reservations
        .filter((reservation) => reservation.status === 'pending')
        .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)),
    [reservations],
  );
  const confirmed = useMemo(
    () =>
      reservations
        .filter((reservation) => reservation.status === 'confirmed' || reservation.status === 'seated')
        .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)),
    [reservations],
  );
  const today = todayIso();
  const todayCount = reservations.filter(
    (reservation) =>
      reservation.date === today && ['pending', 'confirmed', 'seated'].includes(reservation.status),
  ).length;
  const publishedEvents = events.filter((event) => event.status === 'published');
  const upcomingEvents = useMemo(
    () =>
      [...events]
        .filter((event) => event.status !== 'archived')
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .slice(0, 3),
    [events],
  );
  const bookPreview = useMemo(() => {
    const rows = [...pending.slice(0, 3)];
    for (const reservation of confirmed) {
      if (rows.length >= 4) break;
      if (rows.some((row) => row.id === reservation.id)) continue;
      rows.push(reservation);
    }
    return rows;
  }, [pending, confirmed]);

  if (!ready) return null;

  const loading = businessesStatus === 'loading' || (businessId ? state === 'loading' : false);
  const businessError = businessesStatus === 'error' ? businessesError : null;
  const liveError = businessError ?? (state === 'error' ? error : null);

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
          <AppText style={styles.headerHint}>LIVE DASHBOARD</AppText>
        </View>
        <IconButton
          icon="open-outline"
          size={40}
          variant="glass"
          accessibilityLabel="View public profile"
          onPress={() =>
            business
              ? router.push({ pathname: '/business/[id]', params: { id: business.id } })
              : router.push('/business/register')
          }
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.accent}
          />
        }
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        {loading && !business ? (
          <View style={styles.loadingWrap}>
            <AppText style={styles.loadingText}>Loading your venue…</AppText>
          </View>
        ) : null}

        {!loading && !business ? (
          <EmptyState
            icon="storefront-outline"
            title={businessError ? 'Could not load your venue' : 'No venue yet'}
            message={
              businessError ??
              'List your restaurant, café or bar on RADIUS to manage reservations, menus and events.'
            }
            actionLabel={businessError ? 'Try again' : 'List your venue'}
            onAction={() => (businessError ? void reload() : router.push('/business/register'))}
          />
        ) : null}

        {business ? (
          <>
            <HeroCard business={business} />

            {businesses.length > 1 ? (
              <View style={styles.venueRow}>
                {businesses.map((venue) => (
                  <Pressable
                    key={venue.id}
                    onPress={() => {
                      setSelectedId(venue.id);
                      haptic();
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: venue.id === business.id }}
                    style={[styles.venueChip, venue.id === business.id && styles.venueChipActive]}>
                    <AppText
                      numberOfLines={1}
                      style={[
                        styles.venueChipText,
                        venue.id === business.id && { color: colors.white },
                      ]}>
                      {venue.name}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <View style={styles.statRow}>
              <Metric value={String(pending.length)} label="Requests" icon="hourglass-outline" />
              <Metric value={String(todayCount)} label="Today" icon="calendar-outline" />
              <Metric
                value={String(publishedEvents.length)}
                label="Events"
                icon="ticket-outline"
              />
              <Metric
                value={business.reviewCount > 0 ? business.rating.toFixed(1) : '—'}
                label={business.reviewCount > 0 ? `${business.reviewCount} reviews` : 'Rating'}
                icon="star-outline"
              />
            </View>

            {liveError ? (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
                <AppText style={styles.errorText}>{liveError}</AppText>
                <Button label="Retry" size="sm" variant="secondary" onPress={() => void refresh()} />
              </View>
            ) : null}

            <View style={styles.quickGrid}>
              <QuickTile
                icon="create-outline"
                title="Edit profile"
                detail="Details, cover, hours"
                onPress={() => router.push('/business/edit')}
              />
              <QuickTile
                icon="restaurant-outline"
                title="Menu"
                detail="Dishes & portions"
                onPress={() => router.push('/business/menu')}
              />
              <QuickTile
                icon="calendar-outline"
                title="Reservations"
                detail={`${pending.length} awaiting · ${confirmed.length} booked`}
                onPress={() =>
                  router.push({ pathname: '/business/reservations', params: { id: business.id } })
                }
              />
              <QuickTile
                icon="ticket-outline"
                title="Events"
                detail={`${publishedEvents.length} live`}
                onPress={() => router.push({ pathname: '/business/events', params: { id: business.id } })}
              />
              <QuickTile
                icon="qr-code-outline"
                title="Scan tickets"
                detail="Admit guests at the door"
                onPress={() =>
                  router.push({ pathname: '/business/scan', params: { businessId: business.id } })
                }
              />
              <QuickTile
                icon="open-outline"
                title="Public profile"
                detail="What guests see"
                onPress={() =>
                  router.push({ pathname: '/business/[id]', params: { id: business.id } })
                }
              />
              <QuickTile
                icon="images-outline"
                title="Content"
                detail="Reels & photos"
                onPress={() =>
                  router.push({
                    pathname: '/business/content',
                    params: { businessId: business.id },
                  })
                }
              />
            </View>

            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitleWrap}>
                <AppText style={styles.sectionEyebrow}>FRONT OF HOUSE</AppText>
                <SerifText size={27}>The reservation book</SerifText>
              </View>
              <Pressable
                onPress={() =>
                  router.push({ pathname: '/business/reservations', params: { id: business.id } })
                }
                hitSlop={8}
                accessibilityRole="button">
                <AppText style={styles.sectionAction}>Open</AppText>
              </Pressable>
            </View>

            {bookPreview.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="calendar-outline" size={18} color={colors.textMuted} />
                <AppText style={styles.emptyCardText}>
                  No requests or upcoming bookings yet. New requests appear here the moment a guest
                  books.
                </AppText>
              </View>
            ) : (
              <View style={styles.reservationList}>
                {bookPreview.map((reservation) => (
                  <View key={reservation.id} style={styles.reservationCard}>
                    <View style={styles.reservationMain}>
                      <View style={styles.timeBlock}>
                        <AppText style={styles.timeValue}>{formatSlotLabel(reservation.time)}</AppText>
                        <AppText style={styles.timeGuests}>
                          {dateLabel(reservation.date)}
                        </AppText>
                      </View>
                      <View style={styles.reservationCopy}>
                        <View style={styles.reservationNameRow}>
                          <AppText style={styles.guestName} numberOfLines={1}>
                            {reservation.contactName}
                          </AppText>
                          <StatusPill status={reservation.status} />
                        </View>
                        <AppText style={styles.guestNote} numberOfLines={1}>
                          {reservation.partySize}{' '}
                          {reservation.partySize === 1 ? 'guest' : 'guests'}
                          {reservation.occasion ? ` · ${reservation.occasion}` : ''}
                          {reservation.specialRequests ? ` · ${reservation.specialRequests}` : ''}
                        </AppText>
                      </View>
                    </View>

                    {reservation.status === 'pending' ? (
                      <View style={styles.reservationActions}>
                        <Button
                          label="Confirm"
                          size="sm"
                          loading={busyId === reservation.id}
                          disabled={Boolean(busyId)}
                          onPress={() => void act(reservation, 'confirm')}
                          style={styles.actionButton}
                        />
                        <Button
                          label="Decline"
                          size="sm"
                          variant="danger"
                          disabled={Boolean(busyId)}
                          onPress={() => void act(reservation, 'decline')}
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
                          loading={busyId === reservation.id}
                          disabled={Boolean(busyId)}
                          onPress={() => void act(reservation, 'seated')}
                          style={styles.actionButton}
                        />
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>
            )}

            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitleWrap}>
                <AppText style={styles.sectionEyebrow}>{'WHAT\'S ON'}</AppText>
                <SerifText size={27}>Your events</SerifText>
              </View>
              <Pressable
                onPress={() => router.push({ pathname: '/business/events', params: { id: business.id } })}
                hitSlop={8}
                accessibilityRole="button">
                <AppText style={styles.sectionAction}>
                  {events.length > 0 ? 'View all' : 'Create'}
                </AppText>
              </Pressable>
            </View>

            {upcomingEvents.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="ticket-outline" size={18} color={colors.textMuted} />
                <AppText style={styles.emptyCardText}>
                  No events yet. Publish a free event and RADIUS issues a QR ticket for every guest.
                </AppText>
              </View>
            ) : (
              <View style={styles.eventList}>
                {upcomingEvents.map((event) => (
                  <ScalePressable
                    key={event.id}
                    scaleTo={0.99}
                    onPress={() =>
                      router.push({ pathname: '/business/event/[id]', params: { id: event.id } })
                    }
                    style={styles.eventCard}>
                    <View style={styles.eventCopy}>
                      <View style={styles.eventTitleRow}>
                        <AppText style={styles.eventTitle} numberOfLines={1}>
                          {event.title}
                        </AppText>
                        <View
                          style={[
                            styles.eventPill,
                            event.status === 'published' && styles.eventPillLive,
                            event.status === 'cancelled' && styles.eventPillDanger,
                          ]}>
                          <AppText style={styles.eventPillText}>
                            {eventStatusLabel(event.status).toUpperCase()}
                          </AppText>
                        </View>
                      </View>
                      <AppText style={styles.eventMeta}>
                        {formatEventDate(event.startsAt, event.timezone)} · {event.ticketsRemaining}{' '}
                        left ·{' '}
                        {event.fromPrice > 0
                          ? `from ${formatMoney(event.fromPrice, event.currency)}`
                          : 'Free'}
                      </AppText>
                    </View>
                    <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
                  </ScalePressable>
                ))}
              </View>
            )}

            <View style={styles.accountCard}>
              <View style={styles.accountRow}>
                <View style={styles.accountIcon}>
                  <Ionicons name="storefront-outline" size={17} color={colors.accent} />
                </View>
                <View style={styles.accountCopy}>
                  <AppText style={styles.accountLabel}>{business.name}</AppText>
                  <AppText style={styles.accountMeta}>
                    {business.categoryName ?? business.businessType} ·{' '}
                    {costForTwoLabel({
                      costForTwo: business.avgCostForTwo ?? 0,
                      costForTwoKnown: (business.avgCostForTwo ?? 0) > 0,
                    })}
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
                <AppText style={styles.accountAddressText}>
                  {composeAddress({
                    addressLine1: business.addressLine1,
                    addressLine2: business.addressLine2,
                    sector: business.sector,
                    locality: business.locality,
                    city: business.city,
                  })}
                </AppText>
              </View>
              <View style={styles.accountAddress}>
                <Ionicons name="time-outline" size={13} color={colors.textMuted} />
                <AppText style={styles.accountAddressText}>
                  {business.hours?.open && business.hours?.close
                    ? `${business.hours.open} – ${business.hours.close}`
                    : 'Opening hours not set'}
                </AppText>
              </View>
              <View style={styles.accountAddress}>
                <Ionicons name="call-outline" size={13} color={colors.textMuted} />
                <AppText style={styles.accountAddressText}>
                  {business.phone ?? 'Phone not set'}
                </AppText>
              </View>
            </View>

            <View style={styles.noteRow}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.textMuted} />
              <AppText style={styles.noteText}>
                Live data from your RADIUS listing. Reservation decisions, menus, events and ticket
                scans are saved to your venue account.
              </AppText>
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function HeroCard({ business }: { business: ManagedBusiness }) {
  const live = business.status === 'published' && business.approvalStatus === 'approved';
  const pendingReview = business.approvalStatus === 'pending' || business.status === 'draft';
  return (
    <View style={styles.heroCard}>
      <Image
        source={business.coverUrl ? { uri: business.coverUrl } : EMPTY_COVER}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
      />
      <LinearGradient
        colors={['rgba(4,2,3,0.2)', 'rgba(5,3,4,0.62)', 'rgba(8,8,8,0.98)']}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.heroTop}>
        <View style={styles.verifiedPill}>
          <Ionicons
            name={live ? 'checkmark-circle' : 'time-outline'}
            size={11}
            color={live ? colors.accent : colors.amber}
          />
          <AppText style={[styles.verifiedText, !live && { color: colors.amber }]}>
            {live ? 'LIVE ON RADIUS' : pendingReview ? 'IN REVIEW' : 'NOT PUBLISHED'}
          </AppText>
        </View>
        <View style={styles.livePill}>
          <View
            style={[styles.liveDot, !business.bookingAvailable && { backgroundColor: colors.textMuted }]}
          />
          <AppText
            style={[styles.liveText, !business.bookingAvailable && { color: colors.textMuted }]}>
            {business.bookingAvailable ? 'TAKING BOOKINGS' : 'WALK-INS ONLY'}
          </AppText>
        </View>
      </View>
      <View style={styles.heroBottom}>
        <AppText style={styles.heroEyebrow}>
          {(business.categoryName ?? business.businessType).toUpperCase()}
          {business.cuisine ? ` · ${business.cuisine.toUpperCase()}` : ''}
        </AppText>
        <SerifText size={34} lineHeight={37} style={styles.heroTitle}>
          {business.name}
        </SerifText>
        <AppText style={styles.heroTagline} numberOfLines={1}>
          {business.tagline ?? business.city}
        </AppText>
        <View style={styles.heroActions}>
          <Button
            label="Edit profile"
            icon="create-outline"
            size="sm"
            onPress={() => router.push('/business/edit')}
          />
          <Button
            label="Menu"
            icon="restaurant-outline"
            size="sm"
            variant="secondary"
            onPress={() => router.push('/business/menu')}
          />
        </View>
      </View>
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
      <AppText style={styles.metricLabel} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

function QuickTile({
  icon,
  title,
  detail,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail: string;
  onPress: () => void;
}) {
  return (
    <ScalePressable
      onPress={onPress}
      scaleTo={0.97}
      style={styles.quickTile}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}`}>
      <View style={styles.quickIcon}>
        <Ionicons name={icon} size={17} color={colors.accent} />
      </View>
      <AppText style={styles.quickTitle}>{title}</AppText>
      <AppText style={styles.quickDetail} numberOfLines={1}>
        {detail}
      </AppText>
    </ScalePressable>
  );
}

function StatusPill({ status }: { status: ReservationStatus }) {
  const config: Record<string, { color: string; bg: string }> = {
    pending: { color: colors.amber, bg: colors.amberSoft },
    confirmed: { color: colors.accent, bg: colors.accentFaint },
    seated: { color: colors.blue, bg: 'rgba(138,180,255,0.08)' },
    completed: { color: colors.textMuted, bg: colors.surfaceRaised },
    cancelled: { color: colors.danger, bg: colors.dangerSoft },
    declined: { color: colors.danger, bg: colors.dangerSoft },
    no_show: { color: colors.danger, bg: colors.dangerSoft },
  };
  const tone = config[status] ?? config.completed;
  return (
    <View style={[styles.statusPill, { backgroundColor: tone.bg }]}>
      <AppText style={[styles.statusText, { color: tone.color }]}>
        {statusLabel(status).toUpperCase()}
      </AppText>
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
  loadingWrap: {
    paddingVertical: 60,
    alignItems: 'center',
  },
  loadingText: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.textSecondary,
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
  venueRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.lg,
    marginTop: 12,
  },
  venueChip: {
    flex: 1,
    height: 36,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  venueChipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  venueChipText: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    color: colors.textSecondary,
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
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.lg,
    marginTop: 12,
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
  sectionAction: {
    fontFamily: fonts.bold,
    fontSize: 9,
    color: colors.accent,
  },
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: spacing.lg,
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  emptyCardText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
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
    width: 66,
    gap: 1,
  },
  timeValue: {
    fontFamily: fonts.bold,
    fontSize: 12,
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
    flexShrink: 1,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  guestNote: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textMuted,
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
  reservationActions: {
    flexDirection: 'row',
    gap: 7,
    paddingLeft: 77,
  },
  actionButton: {
    flex: 1,
  },
  eventList: {
    paddingHorizontal: spacing.lg,
    gap: 8,
  },
  eventCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  eventCopy: {
    flex: 1,
    gap: 3,
  },
  eventTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  eventTitle: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  eventPill: {
    borderRadius: radii.pill,
    paddingHorizontal: 6,
    paddingVertical: 3,
    backgroundColor: colors.surfaceRaised,
  },
  eventPillLive: {
    backgroundColor: colors.accentFaint,
  },
  eventPillDanger: {
    backgroundColor: colors.dangerSoft,
  },
  eventPillText: {
    fontFamily: fonts.bold,
    fontSize: 6,
    letterSpacing: 0.6,
    color: colors.textSecondary,
  },
  eventMeta: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textMuted,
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
  noteRow: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 26,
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
