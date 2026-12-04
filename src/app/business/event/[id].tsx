import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { FormField } from '@/components/ui/FormField';
import { useToast } from '@/components/ui/Toast';
import {
  createEvent,
  createTicketType,
  deleteTicketType,
  fetchEventDetail,
  fetchEventTicketStats,
  listEventOrders,
  updateEvent,
  updateTicketType,
  uploadEventCover,
  type EventOrderRow,
} from '@/lib/eventApi';
import {
  eventKindLabel,
  formatEventDate,
  formatMoney,
  remainingTickets,
  type EventDetail,
  type EventKind,
  type EventTicketStats,
} from '@/lib/eventModel';
import { useMyBusinesses } from '@/lib/useBusinesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';

const KINDS: EventKind[] = ['live_music', 'workshop', 'party', 'screening', 'tasting', 'dining', 'other'];

function istInputs(iso: string): { date: string; time: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { date: '', time: '' };
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

function istIso(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const parsed = new Date(`${date}T${time}:00+05:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export default function EventEditorScreen() {
  const { id, businessId } = useLocalSearchParams<{ id: string; businessId?: string }>();
  const isNew = id === 'new';
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { ready } = useRequireAuth('/business/events');
  const { businesses } = useMyBusinesses();

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [stats, setStats] = useState<EventTicketStats | null>(null);
  const [orders, setOrders] = useState<EventOrderRow[]>([]);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<EventKind>('live_music');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('19:00');
  const [coverPath, setCoverPath] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);

  const [tierName, setTierName] = useState('');
  const [tierPrice, setTierPrice] = useState('');
  const [tierQuantity, setTierQuantity] = useState('50');
  const [tierLimit, setTierLimit] = useState('4');
  const [addingTier, setAddingTier] = useState(false);

  const venueId = event?.venueId ?? businessId ?? businesses[0]?.id ?? null;
  const venue = businesses.find((row) => row.id === venueId) ?? null;

  const load = useCallback(async () => {
    if (isNew || !id) return;
    try {
      const detail = await fetchEventDetail(id);
      setEvent(detail);
      setError(detail ? null : 'This event could not be found.');
      if (detail) {
        setTitle(detail.title);
        setDescription(detail.description ?? '');
        setKind(detail.eventType);
        const inputs = istInputs(detail.startsAt);
        setDate(inputs.date);
        setTime(inputs.time);
        setCoverPath(detail.coverPath);
        setCoverUrl(detail.coverUrl);
      }
      const [nextStats, nextOrders] = await Promise.all([
        fetchEventTicketStats(id).catch(() => null),
        listEventOrders(id).catch(() => []),
      ]);
      setStats(nextStats);
      setOrders(nextOrders);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load this event');
    } finally {
      setLoading(false);
    }
  }, [id, isNew]);

  useEffect(() => {
    if (!ready) return;
    void load();
  }, [ready, load]);

  const save = async (status?: 'draft' | 'published') => {
    if (!venueId) {
      setError('No venue is attached to this account.');
      return;
    }
    if (!title.trim()) {
      setError('Give the event a title.');
      return;
    }
    const startsAt = istIso(date, time);
    if (!startsAt) {
      setError('Use a date like 2026-12-31 and a time like 19:30.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (isNew) {
        const createdId = await createEvent(venueId, {
          title,
          description,
          eventType: kind,
          startsAt,
          status: status ?? 'draft',
        });
        showToast('Event created — add a ticket tier', 'success');
        router.replace({ pathname: '/business/event/[id]', params: { id: createdId } });
        return;
      }

      const nextStatus =
        status ?? (event?.status === 'published' ? 'published' : 'draft');
      await updateEvent(id, {
        title: title.trim(),
        description: description.trim() || null,
        event_type: kind,
        starts_at: startsAt,
        status: nextStatus,
        cover_path: coverPath,
      });
      showToast(status === 'published' ? 'Event is live' : 'Event saved', 'success');
      await load();
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Could not save the event';
      setError(message);
      showToast(message);
    } finally {
      setSaving(false);
    }
  };

  const pickCover = async () => {
    if (!venueId) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showToast('Allow photo access to upload a poster');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (result.canceled || !result.assets[0]) return;

    setSaving(true);
    try {
      const path = await uploadEventCover(venueId, result.assets[0].uri);
      setCoverPath(path);
      setCoverUrl(result.assets[0].uri);
      if (!isNew) {
        await updateEvent(id, { cover_path: path });
        const signed = await fetchEventDetail(id)
          .then((detail) => detail?.coverUrl ?? null)
          .catch(() => null);
        if (signed) setCoverUrl(signed);
      }
      showToast('Poster updated', 'success');
    } catch (uploadError) {
      showToast(uploadError instanceof Error ? uploadError.message : 'Could not upload the poster');
    } finally {
      setSaving(false);
    }
  };

  const addTier = async () => {
    if (isNew || !id) return;
    const price = Number(tierPrice || '0');
    const quantity = Number(tierQuantity);
    const limit = Number(tierLimit);
    if (!tierName.trim() || !Number.isFinite(price) || price < 0) {
      setError('A ticket tier needs a name and a price of 0 or more.');
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      setError('Quantity must be a whole number of at least 1.');
      return;
    }

    setAddingTier(true);
    setError(null);
    try {
      await createTicketType(id, {
        name: tierName,
        price,
        quantityTotal: quantity,
        perOrderLimit: Number.isFinite(limit) && limit > 0 ? Math.min(Math.round(limit), 20) : 4,
      });
      setTierName('');
      setTierPrice('');
      showToast('Ticket tier added', 'success');
      await load();
    } catch (tierError) {
      const message = tierError instanceof Error ? tierError.message : 'Could not add the tier';
      setError(message);
      showToast(message);
    } finally {
      setAddingTier(false);
    }
  };

  if (!ready) return null;

  if (loading) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton
          icon="arrow-back"
          size={40}
          variant="dark"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">{isNew ? 'New event' : 'Edit event'}</AppText>
          <AppText style={styles.headerHint}>
            {venue ? venue.name.toUpperCase() : 'ORGANISER'}
          </AppText>
        </View>
        <IconButton
          icon="qr-code-outline"
          size={40}
          variant="dark"
          accessibilityLabel="Scan tickets"
          onPress={() =>
            isNew
              ? undefined
              : router.push({
                  pathname: '/business/scan',
                  params: venueId ? { businessId: venueId } : {},
                })
          }
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        {!isNew && event ? (
          <View style={styles.heroCard}>
            {coverUrl ? (
              <Image source={{ uri: coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : (
              <View style={[StyleSheet.absoluteFill, styles.coverFallback]} />
            )}
            <View style={styles.heroOverlay}>
              <AppText style={styles.eyebrow}>{eventKindLabel(event.eventType).toUpperCase()}</AppText>
              <SerifText size={28} lineHeight={30} style={styles.heroTitle}>
                {event.title}
              </SerifText>
              <AppText style={styles.heroMeta}>{formatEventDate(event.startsAt, event.timezone)}</AppText>
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <AppText style={styles.cardEyebrow}>EVENT DETAILS</AppText>
          <FormField label="Title" placeholder="Rooftop jazz night" value={title} onChangeText={setTitle} maxLength={160} />
          <FormField
            label="Description"
            placeholder="What happens, who plays, what to expect"
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={4000}
          />
          <View style={styles.chipRow}>
            {KINDS.map((option) => (
              <Chip
                key={option}
                label={eventKindLabel(option)}
                active={kind === option}
                onPress={() => setKind(option)}
              />
            ))}
          </View>
          <View style={styles.dateRow}>
            <View style={styles.dateField}>
              <FormField label="Date" placeholder="2026-12-31" value={date} onChangeText={setDate} maxLength={10} />
            </View>
            <View style={styles.dateField}>
              <FormField label="Start (IST)" placeholder="19:30" value={time} onChangeText={setTime} maxLength={5} />
            </View>
          </View>
          <Button
            label={coverPath ? 'Replace poster' : 'Upload poster'}
            icon="image-outline"
            variant="secondary"
            size="sm"
            disabled={saving}
            onPress={() => void pickCover()}
          />
          {error ? <AppText style={styles.error}>{error}</AppText> : null}
          <Button
            label={isNew ? 'Create draft event' : saving ? 'Saving…' : 'Save changes'}
            fullWidth
            loading={saving}
            disabled={saving}
            onPress={() => void save()}
          />
          {!isNew ? (
            <Button
              label={event?.status === 'published' ? 'Take off sale' : 'Publish event'}
              icon={event?.status === 'published' ? 'eye-off-outline' : 'eye-outline'}
              variant={event?.status === 'published' ? 'ghost' : 'secondary'}
              fullWidth
              disabled={saving}
              onPress={() => void save(event?.status === 'published' ? 'draft' : 'published')}
            />
          ) : null}
        </View>

        {!isNew && event ? (
          <>
            <View style={styles.card}>
              <AppText style={styles.cardEyebrow}>TICKET TIERS</AppText>
              {event.ticketTypes.length === 0 ? (
                <AppText style={styles.hint}>
                  No tiers yet. Add a free tier (price 0) or a paid one once a payment gateway is
                  connected.
                </AppText>
              ) : null}
              {event.ticketTypes.map((tier) => (
                <View key={tier.id} style={styles.tierRow}>
                  <View style={styles.tierCopy}>
                    <AppText style={styles.tierName}>{tier.name}</AppText>
                    <AppText style={styles.tierMeta}>
                      {formatMoney(tier.price, tier.currency)} · {remainingTickets(tier)} of{' '}
                      {tier.quantityTotal} left · max {tier.perOrderLimit}/order
                    </AppText>
                  </View>
                  <View style={styles.tierActions}>
                    <Chip
                      label={tier.isActive ? 'On sale' : 'Paused'}
                      size="sm"
                      active={tier.isActive}
                      onPress={() => {
                        updateTicketType(tier.id, { is_active: !tier.isActive })
                          .then(load)
                          .catch((toggleError: unknown) =>
                            showToast(
                              toggleError instanceof Error ? toggleError.message : 'Could not update',
                            ),
                          );
                      }}
                    />
                    <IconButton
                      icon="trash-outline"
                      size={32}
                      iconSize={15}
                      variant="danger"
                      accessibilityLabel={`Delete ${tier.name}`}
                      onPress={() => {
                        deleteTicketType(tier.id)
                          .then(load)
                          .catch((deleteError: unknown) =>
                            showToast(
                              deleteError instanceof Error
                                ? deleteError.message
                                : 'Tickets are attached to this tier',
                            ),
                          );
                      }}
                    />
                  </View>
                </View>
              ))}

              <View style={styles.tierForm}>
                <FormField label="Tier name" placeholder="Early bird" value={tierName} onChangeText={setTierName} maxLength={80} />
                <View style={styles.dateRow}>
                  <View style={styles.dateField}>
                    <FormField
                      label="Price"
                      placeholder="0"
                      prefix="₹"
                      value={tierPrice}
                      onChangeText={setTierPrice}
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={styles.dateField}>
                    <FormField
                      label="Quantity"
                      value={tierQuantity}
                      onChangeText={setTierQuantity}
                      keyboardType="number-pad"
                    />
                  </View>
                  <View style={styles.dateField}>
                    <FormField
                      label="Per order"
                      value={tierLimit}
                      onChangeText={setTierLimit}
                      keyboardType="number-pad"
                    />
                  </View>
                </View>
                <Button
                  label="Add tier"
                  icon="add"
                  size="sm"
                  loading={addingTier}
                  disabled={addingTier}
                  onPress={() => void addTier()}
                />
              </View>
            </View>

            <View style={styles.card}>
              <AppText style={styles.cardEyebrow}>ADMISSION</AppText>
              {stats ? (
                <View style={styles.statRow}>
                  <Stat value={`${stats.ticketsIssued}`} label="Issued" />
                  <Stat value={`${stats.ticketsUsed}`} label="Checked in" />
                  <Stat value={`${stats.ticketsValid}`} label="Still valid" />
                  <Stat value={formatMoney(stats.revenue, stats.currency)} label="Paid" />
                </View>
              ) : (
                <AppText style={styles.hint}>Stats appear once the ticketing migration is applied.</AppText>
              )}
              <Button
                label="Scan tickets"
                icon="qr-code-outline"
                variant="secondary"
                fullWidth
                onPress={() =>
                  router.push({
                    pathname: '/business/scan',
                    params: venueId ? { businessId: venueId } : {},
                  })
                }
              />
              {stats && stats.recentScans.length > 0 ? (
                <View style={styles.scanList}>
                  {stats.recentScans.slice(0, 5).map((scan) => (
                    <View key={scan.id} style={styles.scanRow}>
                      <AppText style={styles.scanCode}>{scan.ticketCode ?? '—'}</AppText>
                      <AppText style={styles.scanResult}>
                        {scan.result} · {new Date(scan.createdAt).toLocaleTimeString('en-IN')}
                      </AppText>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            <View style={styles.card}>
              <AppText style={styles.cardEyebrow}>BOOKINGS ({orders.length})</AppText>
              {orders.length === 0 ? (
                <AppText style={styles.hint}>No bookings yet.</AppText>
              ) : null}
              {orders.map((order) => (
                <View key={order.orderId} style={styles.orderRow}>
                  <View style={styles.orderCopy}>
                    <AppText style={styles.orderName}>
                      {order.contactName ?? 'Guest'} · {order.quantity} ticket
                      {order.quantity === 1 ? '' : 's'}
                    </AppText>
                    <AppText style={styles.orderMeta}>
                      {order.orderCode} · {order.paymentStatus.toUpperCase()} · {order.usedCount}/
                      {order.quantity} admitted
                    </AppText>
                    {order.contactEmail || order.contactPhone ? (
                      <AppText style={styles.orderMeta}>
                        {[order.contactEmail, order.contactPhone].filter(Boolean).join(' · ')}
                      </AppText>
                    ) : null}
                  </View>
                  <AppText style={styles.orderAmount}>
                    {order.totalAmount > 0 ? formatMoney(order.totalAmount, order.currency) : 'Free'}
                  </AppText>
                </View>
              ))}
            </View>
          </>
        ) : null}

        {isNew ? (
          <AppText style={styles.hint}>
            Create the draft first, then add ticket tiers and publish. Free tickets work without
            any payment gateway.
          </AppText>
        ) : null}
      </ScrollView>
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: 8,
  },
  headerCopy: { alignItems: 'center', gap: 2 },
  headerHint: { fontFamily: fonts.bold, fontSize: 8, letterSpacing: 1.1, color: colors.accent },
  content: { paddingHorizontal: spacing.lg, paddingTop: 8, gap: 12 },
  heroCard: { height: 220, borderRadius: radii.xl, overflow: 'hidden', backgroundColor: colors.surface },
  coverFallback: { backgroundColor: colors.surfaceRaised },
  heroOverlay: {
    marginTop: 'auto',
    padding: spacing.lg,
    gap: 4,
    backgroundColor: 'rgba(6,4,5,0.55)',
  },
  eyebrow: { fontFamily: fonts.bold, fontSize: 8.5, letterSpacing: 1.3, color: colors.accent },
  heroTitle: { color: colors.white },
  heroMeta: { fontFamily: fonts.medium, fontSize: 10.5, color: colors.textSecondary },
  card: {
    gap: 10,
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardEyebrow: { fontFamily: fonts.bold, fontSize: 8.5, letterSpacing: 1.4, color: colors.textMuted },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  dateRow: { flexDirection: 'row', gap: 8 },
  dateField: { flex: 1 },
  error: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 16, color: colors.danger },
  hint: { fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, color: colors.textMuted },
  tierRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tierCopy: { flex: 1, gap: 2 },
  tierName: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.text },
  tierMeta: { fontFamily: fonts.regular, fontSize: 10, lineHeight: 14, color: colors.textMuted },
  tierActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tierForm: { gap: 8, paddingTop: 4 },
  statRow: { flexDirection: 'row', gap: 8 },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 8,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceRaised,
  },
  statValue: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.text },
  statLabel: {
    fontFamily: fonts.medium,
    fontSize: 8,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  scanList: { gap: 6 },
  scanRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  scanCode: { fontFamily: fonts.semibold, fontSize: 10, color: colors.text, letterSpacing: 0.5 },
  scanResult: { fontFamily: fonts.medium, fontSize: 9.5, color: colors.textMuted },
  orderRow: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  orderCopy: { flex: 1, gap: 2 },
  orderName: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.text },
  orderMeta: { fontFamily: fonts.regular, fontSize: 9.5, lineHeight: 13, color: colors.textMuted },
  orderAmount: { fontFamily: fonts.bold, fontSize: 11, color: colors.text },
});
