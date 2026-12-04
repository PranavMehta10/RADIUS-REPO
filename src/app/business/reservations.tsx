import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { useToast } from '@/components/ui/Toast';
import {
  cancelReservation,
  fetchBusinessReservations,
  fetchReservationSettings,
  reviewReservation,
  saveReservationSettings,
  updateReservationStatus,
} from '@/lib/reservationApi';
import {
  formatReservationDate,
  formatSlotLabel,
  statusLabel,
  type Reservation,
  type ReservationSettings,
} from '@/lib/reservationModel';
import { useMyBusinesses } from '@/lib/useBusinesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';

type Tab = 'requests' | 'upcoming' | 'history';

interface DraftSettings {
  autoConfirm: boolean;
  bookingAvailable: boolean;
  slotIntervalMinutes: string;
  durationMinutes: string;
  slotCapacity: string;
  maxPartySize: string;
  leadTimeMinutes: string;
  maxDaysAhead: string;
  cancellationCutoffMinutes: string;
  cancellationPolicy: string;
}

function toDraft(settings: ReservationSettings | null, bookingAvailable: boolean): DraftSettings {
  return {
    autoConfirm: settings?.autoConfirm ?? false,
    bookingAvailable,
    slotIntervalMinutes: `${settings?.slotIntervalMinutes ?? 30}`,
    durationMinutes: `${settings?.durationMinutes ?? 90}`,
    slotCapacity: `${settings?.slotCapacity ?? 20}`,
    maxPartySize: `${settings?.maxPartySize ?? 8}`,
    leadTimeMinutes: `${settings?.leadTimeMinutes ?? 60}`,
    maxDaysAhead: `${settings?.maxDaysAhead ?? 30}`,
    cancellationCutoffMinutes: `${settings?.cancellationCutoffMinutes ?? 120}`,
    cancellationPolicy: settings?.cancellationPolicy ?? '',
  };
}

function numberOr(value: string, fallback: number): number {
  const parsed = Number(value.replace(/[^0-9]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export default function BusinessReservationsScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth('/business/reservations');
  const { id: routeId } = useLocalSearchParams<{ id?: string }>();
  const { status: businessStatus, businesses } = useMyBusinesses();
  const { showToast } = useToast();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const business =
    businesses.find((venue) => venue.id === (selectedId ?? routeId)) ?? businesses[0] ?? null;

  const [tab, setTab] = useState<Tab>('requests');
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [draft, setDraft] = useState<DraftSettings>(() => toDraft(null, true));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<Reservation | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Reservation | null>(null);
  const [reason, setReason] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const load = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (!business) return;
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      try {
        const [rows, loadedSettings] = await Promise.all([
          fetchBusinessReservations(business.id),
          fetchReservationSettings(business.id),
        ]);
        setReservations(rows);
        setDraft(toDraft(loadedSettings, business.bookingAvailable));
        setError(null);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load reservations');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [business],
  );

  useEffect(() => {
    if (!ready || !business) return;
    let alive = true;
    Promise.all([
      fetchBusinessReservations(business.id),
      fetchReservationSettings(business.id),
    ])
      .then(([rows, loadedSettings]) => {
        if (!alive) return;
        setReservations(rows);
        setDraft(toDraft(loadedSettings, business.bookingAvailable));
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (alive) {
          setError(
            loadError instanceof Error ? loadError.message : 'Could not load reservations',
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ready, business]);

  const requests = useMemo(
    () =>
      reservations
        .filter((reservation) => reservation.status === 'pending')
        .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)),
    [reservations],
  );
  const upcoming = useMemo(
    () =>
      reservations
        .filter((reservation) => reservation.status === 'confirmed' || reservation.status === 'seated')
        .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)),
    [reservations],
  );
  const history = useMemo(
    () =>
      reservations
        .filter(
          (reservation) =>
            !['pending', 'confirmed', 'seated'].includes(reservation.status),
        )
        .sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`)),
    [reservations],
  );

  const visible = tab === 'requests' ? requests : tab === 'upcoming' ? upcoming : history;

  const run = async (id: string, action: () => Promise<unknown>, success: string) => {
    setBusyId(id);
    try {
      await action();
      showToast(success, 'success');
      await load('refresh');
    } catch (actionError) {
      showToast(actionError instanceof Error ? actionError.message : 'Could not update');
    } finally {
      setBusyId(null);
    }
  };

  const accept = (reservation: Reservation) =>
    run(reservation.id, () => reviewReservation(reservation.id, 'confirmed'), 'Reservation confirmed');

  const decline = () => {
    if (!declineTarget) return;
    const target = declineTarget;
    const note = reason.trim() || 'The restaurant could not accept this time.';
    setDeclineTarget(null);
    setReason('');
    void run(target.id, () => reviewReservation(target.id, 'declined', note), 'Request declined');
  };

  const cancel = () => {
    if (!cancelTarget) return;
    const target = cancelTarget;
    const note = reason.trim() || null;
    setCancelTarget(null);
    setReason('');
    void run(target.id, () => cancelReservation(target.id, note), 'Reservation cancelled');
  };

  const saveSettings = async () => {
    if (!business) return;
    setSavingSettings(true);
    try {
      await saveReservationSettings(business.id, {
        autoConfirm: draft.autoConfirm,
        bookingAvailable: draft.bookingAvailable,
        slotIntervalMinutes: numberOr(draft.slotIntervalMinutes, 30),
        durationMinutes: numberOr(draft.durationMinutes, 90),
        slotCapacity: numberOr(draft.slotCapacity, 20),
        maxPartySize: numberOr(draft.maxPartySize, 8),
        leadTimeMinutes: numberOr(draft.leadTimeMinutes, 60),
        maxDaysAhead: numberOr(draft.maxDaysAhead, 30),
        cancellationCutoffMinutes: Math.max(0, Number(draft.cancellationCutoffMinutes.replace(/[^0-9]/g, '') || 120)),
        cancellationPolicy: draft.cancellationPolicy.trim() || null,
      });
      showToast('Reservation settings saved', 'success');
      setSettingsOpen(false);
      await load('refresh');
    } catch (saveError) {
      showToast(saveError instanceof Error ? saveError.message : 'Could not save settings');
    } finally {
      setSavingSettings(false);
    }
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
          <AppText variant="title">Reservations</AppText>
          <AppText style={styles.headerHint}>
            {business ? business.name.toUpperCase() : 'RESTAURANT TOOLS'}
          </AppText>
        </View>
        <IconButton
          icon="options-outline"
          size={40}
          variant="glass"
          accessibilityLabel="Reservation settings"
          onPress={() => setSettingsOpen(true)}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load('refresh')}
            tintColor={colors.accent}
          />
        }
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        {businessStatus === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : !business ? (
          <EmptyState
            icon="storefront-outline"
            title="No venue yet"
            message="Register your restaurant to start taking reservations."
            actionLabel="Register a business"
            onAction={() => router.push('/business/register')}
          />
        ) : (
          <>
            <View style={styles.hero}>
              <AppText style={styles.eyebrow}>FRONT OF HOUSE</AppText>
              <SerifText size={32} lineHeight={35}>
                Requests,{'\n'}
                <SerifText size={32} italic color={colors.accent}>
                  answered.
                </SerifText>
              </SerifText>
              <View style={styles.heroStatus}>
                <View
                  style={[
                    styles.heroDot,
                    { backgroundColor: business.bookingAvailable ? colors.accent : colors.textMuted },
                  ]}
                />
                <AppText style={styles.heroStatusText}>
                  {business.bookingAvailable
                    ? draft.autoConfirm
                      ? 'RESERVATIONS ON · AUTOMATIC CONFIRMATION'
                      : 'RESERVATIONS ON · MANUAL APPROVAL'
                    : 'RESERVATIONS OFF'}
                </AppText>
              </View>
              {!business.hours?.open || !business.hours?.close ? (
                <View style={styles.warning}>
                  <Ionicons name="alert-circle-outline" size={14} color={colors.amber} />
                  <AppText style={styles.warningText}>
                    Add opening hours in your profile so guests can see live slots.
                  </AppText>
                </View>
              ) : null}
            </View>

            {businesses.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.venueRow}>
                {businesses.map((venue) => {
                  const active = venue.id === business.id;
                  return (
                    <Pressable
                      key={venue.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setSelectedId(venue.id)}
                      style={[styles.venueChip, active && styles.venueChipActive]}>
                      <AppText style={[styles.venueChipText, active && styles.venueChipTextActive]}>
                        {venue.name}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            <View style={styles.tabRow}>
              <TabButton
                label="Requests"
                count={requests.length}
                active={tab === 'requests'}
                onPress={() => setTab('requests')}
              />
              <TabButton
                label="Upcoming"
                count={upcoming.length}
                active={tab === 'upcoming'}
                onPress={() => setTab('upcoming')}
              />
              <TabButton
                label="History"
                count={history.length}
                active={tab === 'history'}
                onPress={() => setTab('history')}
              />
            </View>

            {loading ? (
              <View style={styles.center}>
                <ActivityIndicator color={colors.accent} />
              </View>
            ) : error ? (
              <EmptyState
                icon="cloud-offline-outline"
                title="Could not load reservations"
                message={error}
                actionLabel="Retry"
                onAction={() => void load()}
              />
            ) : visible.length === 0 ? (
              <EmptyState
                icon={tab === 'requests' ? 'mail-open-outline' : 'calendar-outline'}
                title={
                  tab === 'requests'
                    ? 'No requests waiting'
                    : tab === 'upcoming'
                      ? 'No confirmed tables yet'
                      : 'Nothing in history yet'
                }
                message={
                  tab === 'requests'
                    ? 'New requests appear here the moment a guest sends one.'
                    : tab === 'upcoming'
                      ? 'Accepted reservations appear here so you can seat them.'
                      : 'Completed, cancelled and no-show reservations are kept here.'
                }
                actionLabel="Refresh"
                onAction={() => void load('refresh')}
              />
            ) : (
              <View style={styles.list}>
                {visible.map((reservation) => (
                  <ReservationAdminCard
                    key={reservation.id}
                    reservation={reservation}
                    busy={busyId === reservation.id}
                    onAccept={() => void accept(reservation)}
                    onDecline={() => {
                      setReason('');
                      setDeclineTarget(reservation);
                    }}
                    onCancel={() => {
                      setReason('');
                      setCancelTarget(reservation);
                    }}
                    onSeated={() =>
                      void run(
                        reservation.id,
                        () => updateReservationStatus(reservation.id, 'seated'),
                        'Marked as arrived',
                      )
                    }
                    onCompleted={() =>
                      void run(
                        reservation.id,
                        () => updateReservationStatus(reservation.id, 'completed'),
                        'Reservation completed',
                      )
                    }
                    onNoShow={() =>
                      void run(
                        reservation.id,
                        () => updateReservationStatus(reservation.id, 'no_show'),
                        'Marked as no-show',
                      )
                    }
                  />
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>

      <BottomSheet
        visible={Boolean(declineTarget)}
        onClose={() => setDeclineTarget(null)}
        title="Decline this request?"
        subtitle="The guest sees your note in the app.">
        <View style={styles.sheet}>
          <FormField
            label="Reason (shown to the guest)"
            value={reason}
            onChangeText={setReason}
            placeholder="Fully booked, private event, table unavailable…"
            maxLength={500}
            multiline
          />
          <Button label="Reject request" variant="danger" fullWidth onPress={decline} />
          <Button
            label="Keep it"
            variant="ghost"
            fullWidth
            onPress={() => {
              setDeclineTarget(null);
              setReason('');
            }}
          />
        </View>
      </BottomSheet>

      <BottomSheet
        visible={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel this reservation?"
        subtitle="The guest is notified with your reason.">
        <View style={styles.sheet}>
          <FormField
            label="Reason"
            value={reason}
            onChangeText={setReason}
            placeholder="Kitchen closure, double booking, emergency…"
            maxLength={500}
            multiline
          />
          <Button
            label="Cancel reservation"
            variant="danger"
            icon="close-circle-outline"
            fullWidth
            onPress={cancel}
          />
          <Button
            label="Keep reservation"
            variant="ghost"
            fullWidth
            onPress={() => {
              setCancelTarget(null);
              setReason('');
            }}
          />
        </View>
      </BottomSheet>

      <BottomSheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Reservation settings"
        subtitle={business?.name}>
        <ScrollView style={styles.settingsScroll} keyboardShouldPersistTaps="handled">
          <View style={styles.sheet}>
            <ToggleRow
              label="Accept reservations"
              hint="Guests can request tables from your public page."
              value={draft.bookingAvailable}
              onChange={() => setDraft((current) => ({ ...current, bookingAvailable: !current.bookingAvailable }))}
            />
            <ToggleRow
              label="Automatic confirmation"
              hint="Off: you approve each request. On: free slots are confirmed instantly."
              value={draft.autoConfirm}
              onChange={() => setDraft((current) => ({ ...current, autoConfirm: !current.autoConfirm }))}
            />
            <View style={styles.grid}>
              <View style={styles.gridItem}>
                <FormField
                  label="Duration (min)"
                  value={draft.durationMinutes}
                  onChangeText={(value) => setDraft((current) => ({ ...current, durationMinutes: value }))}
                  keyboardType="number-pad"
                />
              </View>
              <View style={styles.gridItem}>
                <FormField
                  label="Slot interval (min)"
                  value={draft.slotIntervalMinutes}
                  onChangeText={(value) =>
                    setDraft((current) => ({ ...current, slotIntervalMinutes: value }))
                  }
                  keyboardType="number-pad"
                />
              </View>
              <View style={styles.gridItem}>
                <FormField
                  label="Seats per slot"
                  value={draft.slotCapacity}
                  onChangeText={(value) => setDraft((current) => ({ ...current, slotCapacity: value }))}
                  keyboardType="number-pad"
                />
              </View>
              <View style={styles.gridItem}>
                <FormField
                  label="Max party"
                  value={draft.maxPartySize}
                  onChangeText={(value) => setDraft((current) => ({ ...current, maxPartySize: value }))}
                  keyboardType="number-pad"
                />
              </View>
              <View style={styles.gridItem}>
                <FormField
                  label="Lead time (min)"
                  value={draft.leadTimeMinutes}
                  onChangeText={(value) =>
                    setDraft((current) => ({ ...current, leadTimeMinutes: value }))
                  }
                  keyboardType="number-pad"
                />
              </View>
              <View style={styles.gridItem}>
                <FormField
                  label="Days ahead"
                  value={draft.maxDaysAhead}
                  onChangeText={(value) => setDraft((current) => ({ ...current, maxDaysAhead: value }))}
                  keyboardType="number-pad"
                />
              </View>
            </View>
            <FormField
              label="Customer cancellation cutoff (min)"
              value={draft.cancellationCutoffMinutes}
              onChangeText={(value) =>
                setDraft((current) => ({ ...current, cancellationCutoffMinutes: value }))
              }
              keyboardType="number-pad"
              hint="Guests cannot cancel online inside this window. You always can."
            />
            <FormField
              label="Cancellation policy"
              value={draft.cancellationPolicy}
              onChangeText={(value) =>
                setDraft((current) => ({ ...current, cancellationPolicy: value }))
              }
              placeholder="Cancel up to 2 hours before your table."
              multiline
              maxLength={1000}
            />
            <Button
              label={savingSettings ? 'Saving…' : 'Save settings'}
              loading={savingSettings}
              fullWidth
              onPress={() => void saveSettings()}
            />
          </View>
        </ScrollView>
      </BottomSheet>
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
      <AppText style={[styles.tabText, active && { color: colors.white }]}>{label}</AppText>
      <View style={[styles.tabBadge, active && styles.tabBadgeActive]}>
        <AppText style={[styles.tabBadgeText, active && { color: colors.white }]}>{count}</AppText>
      </View>
    </Pressable>
  );
}

function ToggleRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: () => void;
}) {
  return (
    <Pressable
      onPress={onChange}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      style={styles.toggleRow}>
      <View style={styles.toggleCopy}>
        <AppText style={styles.toggleLabel}>{label}</AppText>
        <AppText style={styles.toggleHint}>{hint}</AppText>
      </View>
      <View style={[styles.toggle, value && styles.toggleOn]}>
        <View style={[styles.toggleKnob, value && styles.toggleKnobOn]} />
      </View>
    </Pressable>
  );
}

function ReservationAdminCard({
  reservation,
  busy,
  onAccept,
  onDecline,
  onCancel,
  onSeated,
  onCompleted,
  onNoShow,
}: {
  reservation: Reservation;
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onCancel: () => void;
  onSeated: () => void;
  onCompleted: () => void;
  onNoShow: () => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View style={styles.cardDateBlock}>
          <AppText style={styles.cardDate}>{formatReservationDate(reservation.date).toUpperCase()}</AppText>
          <AppText style={styles.cardTime}>{formatSlotLabel(reservation.time)}</AppText>
        </View>
        <View style={styles.cardStatus}>
          <AppText style={styles.cardStatusText}>{statusLabel(reservation.status)}</AppText>
          <AppText style={styles.cardRef}>{reservation.reference}</AppText>
        </View>
      </View>

      <View style={styles.cardBody}>
        <AppText style={styles.cardName}>{reservation.contactName}</AppText>
        <AppText style={styles.cardMeta}>
          {reservation.partySize} {reservation.partySize === 1 ? 'guest' : 'guests'} ·{' '}
          {reservation.contactPhone}
        </AppText>
        {reservation.occasion ? (
          <AppText style={styles.cardMeta}>Occasion · {reservation.occasion}</AppText>
        ) : null}
        {reservation.specialRequests ? (
          <View style={styles.cardNote}>
            <Ionicons name="chatbox-ellipses-outline" size={12} color={colors.textMuted} />
            <AppText style={styles.cardNoteText}>{reservation.specialRequests}</AppText>
          </View>
        ) : null}
        {reservation.reviewNote ? (
          <AppText style={styles.cardMeta}>Your note · {reservation.reviewNote}</AppText>
        ) : null}
        {reservation.cancellationReason ? (
          <AppText style={styles.cardMeta}>Cancelled · {reservation.cancellationReason}</AppText>
        ) : null}
      </View>

      {reservation.status === 'pending' ? (
        <View style={styles.actions}>
          <Button
            label="Reject"
            variant="danger"
            size="sm"
            disabled={busy}
            onPress={onDecline}
            style={styles.action}
          />
          <Button
            label={busy ? 'Working…' : 'Accept'}
            size="sm"
            disabled={busy}
            onPress={onAccept}
            style={styles.action}
          />
        </View>
      ) : null}

      {reservation.status === 'confirmed' ? (
        <View style={styles.actions}>
          <Button
            label="No-show"
            variant="secondary"
            size="sm"
            disabled={busy}
            onPress={onNoShow}
            style={styles.action}
          />
          <Button
            label="Arrived"
            size="sm"
            disabled={busy}
            onPress={onSeated}
            style={styles.action}
          />
          <Button
            label="Cancel"
            variant="danger"
            size="sm"
            disabled={busy}
            onPress={onCancel}
            style={styles.action}
          />
        </View>
      ) : null}

      {reservation.status === 'seated' ? (
        <View style={styles.actions}>
          <Button
            label="No-show"
            variant="secondary"
            size="sm"
            disabled={busy}
            onPress={onNoShow}
            style={styles.action}
          />
          <Button
            label="Complete"
            size="sm"
            disabled={busy}
            onPress={onCompleted}
            style={styles.action}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  headerCopy: { flex: 1, gap: 2 },
  headerHint: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  content: { paddingTop: spacing.sm },
  center: { alignItems: 'center', paddingVertical: 50 },
  hero: { paddingHorizontal: spacing.lg, gap: 10 },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.6,
    color: colors.accent,
  },
  heroStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  heroDot: { width: 5, height: 5, borderRadius: 3 },
  heroStatusText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.9,
    color: colors.textSecondary,
  },
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    padding: 11,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'rgba(255,184,74,0.28)',
    backgroundColor: 'rgba(255,184,74,0.06)',
  },
  warningText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textSecondary,
  },
  venueRow: { flexDirection: 'row', gap: 8, paddingHorizontal: spacing.lg, marginTop: 16 },
  venueChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  venueChipActive: { borderColor: colors.accentBorder, backgroundColor: colors.accentFaint },
  venueChipText: { fontSize: 12, color: colors.textSecondary },
  venueChipTextActive: { color: colors.white, fontFamily: fonts.semibold },
  tabRow: { flexDirection: 'row', gap: 7, paddingHorizontal: spacing.lg, marginTop: 18 },
  tab: {
    flex: 1,
    height: 42,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  tabActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  tabText: { fontFamily: fonts.bold, fontSize: 10.5, color: colors.textSecondary },
  tabBadge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeActive: { backgroundColor: 'rgba(0,0,0,0.12)' },
  tabBadgeText: { fontFamily: fonts.bold, fontSize: 8, color: colors.textMuted },
  list: { paddingHorizontal: spacing.lg, paddingTop: 14, gap: 11 },
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 10,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  cardDateBlock: { gap: 2 },
  cardDate: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  cardTime: { fontFamily: fonts.bold, fontSize: 18, color: colors.text },
  cardStatus: { alignItems: 'flex-end', gap: 3 },
  cardStatusText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.9,
    color: colors.textSecondary,
  },
  cardRef: { fontFamily: fonts.regular, fontSize: 8.5, color: colors.textMuted },
  cardBody: { gap: 4 },
  cardName: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  cardMeta: { fontFamily: fonts.regular, fontSize: 10, color: colors.textSecondary },
  cardNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    padding: 9,
    borderRadius: 10,
    backgroundColor: colors.surfaceSoft,
    marginTop: 3,
  },
  cardNoteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  actions: { flexDirection: 'row', gap: 7, marginTop: 2 },
  action: { flex: 1 },
  sheet: { gap: 10 },
  settingsScroll: { maxHeight: 520 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  gridItem: { width: '47%' },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  toggleCopy: { flex: 1, gap: 2 },
  toggleLabel: { fontFamily: fonts.semibold, fontSize: 12, color: colors.text },
  toggleHint: { fontFamily: fonts.regular, fontSize: 9, lineHeight: 13, color: colors.textMuted },
  toggle: {
    width: 44,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surfaceRaised,
    padding: 3,
    justifyContent: 'center',
  },
  toggleOn: { backgroundColor: colors.accent },
  toggleKnob: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.textMuted,
  },
  toggleKnobOn: { backgroundColor: colors.white, alignSelf: 'flex-end' },
});
