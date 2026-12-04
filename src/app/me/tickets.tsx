import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { fetchMyTicketOrders } from '@/lib/eventApi';
import {
  bookingReference,
  formatEventDate,
  formatMoney,
  type TicketOrder,
} from '@/lib/eventModel';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';

function statusCopy(order: TicketOrder): { label: string; tone: 'accent' | 'muted' | 'danger' } {
  if (order.paymentStatus === 'refunded') return { label: 'REFUNDED', tone: 'muted' };
  if (order.paymentStatus === 'paid') return { label: 'CONFIRMED', tone: 'accent' };
  if (order.status === 'failed') return { label: 'PAYMENT FAILED', tone: 'danger' };
  if (order.status === 'cancelled') return { label: 'CANCELLED', tone: 'muted' };
  return { label: 'PAYMENT PENDING', tone: 'muted' };
}

export default function MyTicketsScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth('/me/tickets');
  const [orders, setOrders] = useState<TicketOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    if (mode === 'refresh') setRefreshing(true);
    try {
      setOrders(await fetchMyTicketOrders());
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load your tickets');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    void load();
  }, [ready, load]);

  if (!ready) return null;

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
          <AppText variant="title">My tickets</AppText>
          <AppText style={styles.headerHint}>EVENT BOOKINGS</AppText>
        </View>
        <IconButton
          icon="calendar-outline"
          size={40}
          variant="dark"
          accessibilityLabel="Browse events"
          onPress={() => router.replace('/events')}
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
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR WALLET</AppText>
          <SerifText size={34} lineHeight={36}>
            Tickets in{'\n'}
            <SerifText size={34} italic color={colors.accent}>
              one place.
            </SerifText>
          </SerifText>
        </View>

        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : null}

        {!loading && error ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Could not load your tickets"
            message={error}
            actionLabel="Retry"
            onAction={() => void load('refresh')}
          />
        ) : null}

        {!loading && !error && orders.length === 0 ? (
          <EmptyState
            icon="ticket-outline"
            title="No tickets yet"
            message="Book a concert, workshop or festival and your QR ticket will live here."
            actionLabel="Browse events"
            onAction={() => router.replace('/events')}
          />
        ) : null}

        {orders.map((order) => {
          const status = statusCopy(order);
          return (
            <ScalePressable
              key={order.orderId}
              scaleTo={0.99}
              accessibilityRole="button"
              onPress={() =>
                router.push({ pathname: '/tickets/[id]', params: { id: order.orderId } })
              }
              style={styles.card}>
              <View style={styles.cardTop}>
                <AppText style={styles.reference}>{bookingReference(order)}</AppText>
                <View
                  style={[
                    styles.pill,
                    status.tone === 'accent' && styles.pillAccent,
                    status.tone === 'danger' && styles.pillDanger,
                  ]}>
                  <AppText style={styles.pillText}>{status.label}</AppText>
                </View>
              </View>
              <AppText variant="title" style={styles.title} numberOfLines={2}>
                {order.event?.title ?? 'Event'}
              </AppText>
              <AppText style={styles.meta}>
                {order.event
                  ? formatEventDate(order.event.startsAt, order.event.timezone)
                  : ''}
              </AppText>
              <View style={styles.footer}>
                <AppText style={styles.meta}>
                  {order.quantity} × {order.ticketTypeName}
                </AppText>
                <View style={styles.cta}>
                  <AppText style={styles.ctaText}>
                    {order.paymentStatus === 'paid'
                      ? 'View QR'
                      : order.totalAmount > 0
                        ? formatMoney(order.totalAmount, order.currency)
                        : 'Free'}
                  </AppText>
                  <Ionicons name="chevron-forward" size={13} color={colors.accent} />
                </View>
              </View>
            </ScalePressable>
          );
        })}

        <Button
          label="Browse events"
          icon="calendar-outline"
          variant="secondary"
          fullWidth
          onPress={() => router.replace('/events')}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: 8,
  },
  headerCopy: { alignItems: 'center', gap: 2 },
  headerHint: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  content: { paddingHorizontal: spacing.lg, paddingTop: 10, gap: 12 },
  hero: { gap: 6, marginBottom: 4 },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.7,
    color: colors.accent,
  },
  loading: { paddingVertical: 30, alignItems: 'center' },
  card: {
    gap: 5,
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reference: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.2,
    color: colors.textMuted,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceRaised,
  },
  pillAccent: { backgroundColor: colors.accentSoft },
  pillDanger: { backgroundColor: colors.dangerSoft },
  pillText: { fontFamily: fonts.bold, fontSize: 8, letterSpacing: 1, color: colors.text },
  title: { fontSize: 15, lineHeight: 18, color: colors.text },
  meta: { fontFamily: fonts.medium, fontSize: 10.5, color: colors.textMuted },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ctaText: { fontFamily: fonts.bold, fontSize: 10.5, color: colors.accent },
});
