import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import * as WebBrowser from 'expo-web-browser';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/Toast';
import {
  cancelTicketOrder,
  confirmTicketOrder,
  fetchTicketOrder,
  refreshTicketOrder,
  waitForTickets,
} from '@/lib/eventApi';
import {
  bookingReference,
  formatEventDate,
  formatMoney,
  qrValueFor,
  ticketStatusLabel,
  type TicketOrder,
} from '@/lib/eventModel';
import { parsePaymentCallback } from '@/lib/paymentModel';
import { colors, fonts, radii, spacing } from '@/theme';

const CALLBACK_SCHEME = 'radius://payment/callback';

export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [order, setOrder] = useState<TicketOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (!id) return;
      if (mode === 'refresh') setRefreshing(true);
      try {
        const row = await fetchTicketOrder(id);
        setOrder(row);
        setError(row ? null : 'This booking could not be found.');
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load this booking');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const retryPayment = async () => {
    if (!order?.checkoutUrl) return;
    setBusy(true);
    try {
      let callbackUrl: string | null = null;
      if (Platform.OS === 'web') {
        await WebBrowser.openBrowserAsync(order.checkoutUrl);
      } else {
        const result = await WebBrowser.openAuthSessionAsync(order.checkoutUrl, CALLBACK_SCHEME);
        if (result.type === 'success') callbackUrl = result.url;
      }

      if (callbackUrl) {
        const params = parsePaymentCallback(callbackUrl);
        if (params) await confirmTicketOrder(order.orderId, params);
      }

      const settled = await waitForTickets(order.orderId);
      setOrder(settled);
      if (settled.paymentStatus === 'paid') {
        showToast('Payment verified — tickets issued', 'success');
      } else if (settled.status === 'failed') {
        showToast(settled.failureReason ?? 'The payment did not go through');
      } else {
        showToast('Payment is still being confirmed — pull to refresh');
      }
    } catch (payError) {
      showToast(payError instanceof Error ? payError.message : 'Payment could not be completed');
    } finally {
      setBusy(false);
    }
  };

  const abandon = async () => {
    if (!order) return;
    setBusy(true);
    try {
      setOrder(await cancelTicketOrder(order.orderId));
      showToast('Checkout cancelled — no tickets were issued');
    } catch (cancelError) {
      showToast(cancelError instanceof Error ? cancelError.message : 'Could not cancel');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (!order) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 70 }]}>
        <EmptyState
          icon="ticket-outline"
          title="Booking not found"
          message={error ?? 'This booking is no longer available.'}
          actionLabel="My tickets"
          onAction={() => router.replace('/me/tickets')}
        />
      </View>
    );
  }

  const paid = order.paymentStatus === 'paid';
  const pending = order.status === 'pending';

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
          <AppText variant="title">Your tickets</AppText>
          <AppText style={styles.headerHint}>{bookingReference(order)}</AppText>
        </View>
        <IconButton
          icon="refresh-outline"
          size={40}
          variant="dark"
          accessibilityLabel="Refresh booking"
          onPress={() => {
            if (!id) return;
            refreshTicketOrder(id)
              .then(setOrder)
              .catch(() => undefined);
          }}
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
          <AppText style={styles.eyebrow}>{paid ? 'CONFIRMED' : 'PAYMENT PENDING'}</AppText>
          <SerifText size={32} lineHeight={34}>
            {order.event?.title ?? 'Event tickets'}
          </SerifText>
          <AppText style={styles.meta}>
            {order.event
              ? `${formatEventDate(order.event.startsAt, order.event.timezone)}${
                  order.event.venue ? ` · ${order.event.venue}` : ''
                }`
              : ''}
          </AppText>
        </View>

        <View style={styles.summaryCard}>
          <Row label="BOOKING REFERENCE" value={bookingReference(order)} mono />
          <Row label="TICKETS" value={`${order.quantity} × ${order.ticketTypeName}`} />
          <Row
            label="TOTAL"
            value={order.totalAmount > 0 ? formatMoney(order.totalAmount, order.currency) : 'Free'}
          />
          <Row
            label="PAYMENT"
            value={
              paid
                ? `Paid${order.paymentReference ? ` · ${order.paymentReference}` : ''}`
                : order.status === 'cancelled'
                  ? 'Cancelled'
                  : order.status === 'failed'
                    ? 'Failed'
                    : 'Awaiting payment'
            }
          />
          {order.failureReason && !paid ? (
            <AppText style={styles.failure}>{order.failureReason}</AppText>
          ) : null}
        </View>

        {paid ? (
          <View style={styles.tickets}>
            <AppText style={styles.cardEyebrow}>ADMISSION</AppText>
            {order.tickets.map((ticket) => (
              <View key={ticket.id} style={styles.ticketCard}>
                <View style={styles.qrWrap}>
                  {ticket.status === 'valid' ? (
                    <QRCode
                      value={qrValueFor(ticket)}
                      size={188}
                      color="#080808"
                      backgroundColor="#FFFFFF"
                    />
                  ) : (
                    <View style={styles.qrVoid}>
                      <Ionicons name="close-circle-outline" size={30} color={colors.textMuted} />
                      <AppText style={styles.qrVoidText}>{ticketStatusLabel(ticket.status)}</AppText>
                    </View>
                  )}
                </View>
                <View style={styles.ticketCopy}>
                  <AppText style={styles.ticketCode}>{ticket.ticketCode}</AppText>
                  <AppText style={styles.ticketName}>{ticket.attendeeName ?? 'Guest'}</AppText>
                  <View
                    style={[
                      styles.statusPill,
                      ticket.status === 'used' && styles.statusPillMuted,
                    ]}>
                    <AppText style={styles.statusText}>{ticketStatusLabel(ticket.status)}</AppText>
                  </View>
                  {ticket.usedAt ? (
                    <AppText style={styles.ticketHint}>
                      Scanned {new Date(ticket.usedAt).toLocaleString('en-IN')}
                    </AppText>
                  ) : (
                    <AppText style={styles.ticketHint}>Show this at the entrance.</AppText>
                  )}
                </View>
              </View>
            ))}
            <AppText style={styles.fine}>
              One QR per person. Each code is single-use and validated by the event team — sharing
              a screenshot will not admit a second guest.
            </AppText>
          </View>
        ) : null}

        {!paid && order.checkoutUrl ? (
          <View style={styles.actions}>
            <Button
              label="Complete payment"
              icon="lock-closed"
              fullWidth
              loading={busy}
              disabled={busy}
              onPress={() => void retryPayment()}
            />
            {pending ? (
              <Button
                label="Cancel this booking"
                variant="ghost"
                fullWidth
                disabled={busy}
                onPress={() => void abandon()}
              />
            ) : null}
          </View>
        ) : null}

        {!paid && !order.checkoutUrl && pending ? (
          <View style={styles.actions}>
            <AppText style={styles.hint}>
              This booking is waiting for the organiser to enable online payment. No money has been
              taken.
            </AppText>
            <Button
              label="Cancel this booking"
              variant="ghost"
              fullWidth
              disabled={busy}
              onPress={() => void abandon()}
            />
          </View>
        ) : null}

        <Button
          label="All my tickets"
          variant="secondary"
          fullWidth
          onPress={() => router.replace('/me/tickets')}
        />
      </ScrollView>
    </View>
  );
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.row}>
      <AppText style={styles.rowLabel}>{label}</AppText>
      <AppText style={[styles.rowValue, mono && styles.mono]} numberOfLines={1}>
        {value}
      </AppText>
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
  headerHint: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  content: { paddingHorizontal: spacing.lg, paddingTop: 8, gap: 14 },
  hero: { gap: 6 },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.7,
    color: colors.accent,
  },
  meta: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.textSecondary },
  summaryCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: 9,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowLabel: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.2,
    color: colors.textMuted,
  },
  rowValue: {
    flex: 1,
    textAlign: 'right',
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  mono: { fontFamily: fonts.bold, letterSpacing: 1, fontSize: 11 },
  failure: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 16, color: colors.danger },
  tickets: { gap: 10 },
  cardEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.4,
    color: colors.textMuted,
  },
  ticketCard: {
    flexDirection: 'row',
    gap: 14,
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  qrWrap: {
    width: 204,
    height: 204,
    borderRadius: radii.md,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  qrVoid: { alignItems: 'center', gap: 6 },
  qrVoidText: { fontFamily: fonts.bold, fontSize: 10, color: colors.textMuted },
  ticketCopy: { flex: 1, gap: 4 },
  ticketCode: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    color: colors.text,
  },
  ticketName: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.textSecondary },
  statusPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.accentSoft,
    marginTop: 2,
  },
  statusPillMuted: { backgroundColor: colors.surfaceRaised },
  statusText: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1,
    color: colors.text,
  },
  ticketHint: { fontFamily: fonts.regular, fontSize: 9.5, lineHeight: 13, color: colors.textMuted },
  fine: { fontFamily: fonts.regular, fontSize: 10, lineHeight: 14, color: colors.textMuted },
  actions: { gap: 8 },
  hint: { fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 16, color: colors.textMuted },
});
