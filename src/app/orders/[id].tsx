import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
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
import { cancelFoodOrder, fetchFoodOrder } from '@/lib/orderApi';
import {
  canCustomerCancel,
  isOrderActive,
  newOrderToken,
  statusLabel,
  statusMessage,
  statusStep,
  type FoodOrder,
} from '@/lib/orderModel';
import {
  beginOrderPayment,
  confirmOrderPayment,
  fetchOrderPayment,
  refreshOrderPayment,
  requestOrderRefund,
  waitForCheckoutLink,
  waitForPaymentSettlement,
} from '@/lib/paymentApi';
import {
  canOfferOnlineCheckout,
  canRequestRefund,
  canRetryPayment,
  formatMinor,
  isCheckoutPending,
  paymentBadge,
  parsePaymentCallback,
  paymentMessage,
  refundActionLabel,
  transactionReference,
  type OrderPaymentSummary,
} from '@/lib/paymentModel';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { formatCost, pluralize } from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';

const STEPS = [
  { key: 'placed', label: 'Sent' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'completed', label: 'Completed' },
] as const;

function formatWhen(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function OrderStatusScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth(id ? `/orders/${id}` : undefined);
  const { showToast } = useToast();

  const [order, setOrder] = useState<FoodOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [payment, setPayment] = useState<OrderPaymentSummary | null>(null);
  const [paying, setPaying] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const activeRef = useRef(true);

  const load = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (!id) return;
      if (mode === 'refresh') setRefreshing(true);
      try {
        const row = await fetchFoodOrder(id);
        setOrder(row);
        setError(row ? null : 'This order could not be found.');
        setPayment(await fetchOrderPayment(id));
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load this order');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id],
  );

  useEffect(() => {
    if (!ready || !id) return;
    let alive = true;
    Promise.all([
      fetchFoodOrder(id),
      fetchOrderPayment(id).catch(() => null),
    ])
      .then(([row, pay]) => {
        if (!alive) return;
        setOrder(row);
        setPayment(pay);
        setError(row ? null : 'This order could not be found.');
      })
      .catch((loadError: unknown) => {
        if (alive) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load this order');
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ready, id]);

  useEffect(() => {
    activeRef.current = order ? isOrderActive(order.status) : true;
  }, [order]);

  useEffect(() => {
    if (!ready || !id) return;
    // Live status: poll while the order is still moving through the kitchen.
    const timer = setInterval(() => {
      if (!activeRef.current) return;
      fetchFoodOrder(id)
        .then((row) => {
          if (row) setOrder(row);
        })
        .catch(() => undefined);
      // Payment confirmation can land while the customer is away (a closed
      // checkout tab, a delayed webhook), so the order screen keeps asking the
      // server for the verified state.
      refreshOrderPayment(id)
        .then((next) => setPayment(next))
        .catch(() => undefined);
    }, 10000);
    return () => clearInterval(timer);
  }, [ready, id]);

  const startPayment = async () => {
    if (!id) return;
    setPaying(true);
    setPaymentError(null);
    try {
      const begun = await beginOrderPayment(id, newOrderToken());
      setPayment(begun);
      if (begun.paymentStatus === 'paid') {
        showToast('This order is already paid', 'success');
        return;
      }
      if (!begun.gatewayConfigured) {
        throw new Error('This restaurant has not connected online payment yet');
      }

      // The hosted link is created by an outbound call from the database, so it
      // can take a moment to appear.
      const ready = begun.payment?.checkoutUrl ? begun : await waitForCheckoutLink(id);
      setPayment(ready);
      const checkoutUrl = ready.payment?.checkoutUrl;
      if (!checkoutUrl) {
        throw new Error(
          ready.payment?.failureReason ?? 'The payment page could not be opened. Try again.',
        );
      }

      // Native opens a browser session that closes on the signed return URL.
      // Web has no such session, so it opens a tab and relies on the server
      // polling the gateway (refresh_order_payment) for confirmation.
      let callbackUrl: string | null = null;
      if (Platform.OS === 'web') {
        await WebBrowser.openBrowserAsync(checkoutUrl);
      } else {
        const result = await WebBrowser.openAuthSessionAsync(
          checkoutUrl,
          'radius://payment/callback',
        );
        if (result.type === 'success') callbackUrl = result.url;
      }

      // A signed callback lets the server verify the capture immediately. The
      // browser closing is not proof of payment either way.
      if (callbackUrl) {
        const params = parsePaymentCallback(callbackUrl);
        if (params) {
          try {
            setPayment(await confirmOrderPayment(id, params));
          } catch (confirmError) {
            setPaymentError(
              confirmError instanceof Error
                ? confirmError.message
                : 'That payment could not be verified',
            );
          }
        }
      }

      const settled = await waitForPaymentSettlement(id);
      setPayment(settled);
      if (settled.paymentStatus === 'paid') {
        showToast('Payment received', 'success');
      } else if (settled.paymentStatus === 'refunded') {
        showToast('Payment refunded', 'success');
      } else if (isCheckoutPending(settled)) {
        showToast('Payment is still being confirmed — this screen updates automatically');
      } else if (settled.payment?.state === 'failed') {
        showToast(settled.payment.failureReason ?? 'The payment did not go through');
      }
    } catch (payError) {
      const message =
        payError instanceof Error ? payError.message : 'Payment could not be started';
      setPaymentError(message);
      showToast(message);
      await refreshOrderPayment(id)
        .then((next) => setPayment(next))
        .catch(() => undefined);
    } finally {
      setPaying(false);
    }
  };

  const submitRefund = async () => {
    if (!id) return;
    setRefunding(true);
    try {
      const next = await requestOrderRefund(id, 'Order cancelled');
      setPayment(next);
      showToast('Refund requested', 'success');
    } catch (refundError) {
      showToast(
        refundError instanceof Error ? refundError.message : 'Could not request the refund',
      );
    } finally {
      setRefunding(false);
    }
  };

  const submitCancellation = async () => {
    if (!id) return;
    setCancelling(true);
    try {
      await cancelFoodOrder(id, reason);
      setCancelOpen(false);
      setReason('');
      showToast('Order cancelled', 'success');
      await load('refresh');
      // A paid order cancelled here is queued for an automatic refund.
      await refreshOrderPayment(id)
        .then((next) => setPayment(next))
        .catch(() => undefined);
    } catch (cancelError) {
      showToast(cancelError instanceof Error ? cancelError.message : 'Could not cancel the order');
    } finally {
      setCancelling(false);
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

  if (!order) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 70, paddingHorizontal: spacing.lg }]}>
        <EmptyState
          icon="receipt-outline"
          title="Order not found"
          message={error ?? 'This order is no longer available.'}
          actionLabel="Your orders"
          onAction={() => router.replace('/me/orders')}
        />
      </View>
    );
  }

  const step = statusStep(order.status);
  const cancelled = order.status === 'cancelled';
  const paymentInfo = paymentBadge({
    paymentStatus: payment?.paymentStatus ?? 'unpaid',
    refundStatus: payment?.refundStatus ?? 'none',
    orderStatus: order.status,
  });
  const canPay = canOfferOnlineCheckout(payment, order.status);
  const canRefund = canRequestRefund(payment, order.status);
  const reference = transactionReference(payment);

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
          <AppText variant="title">Order {order.reference}</AppText>
          <AppText style={styles.headerHint}>{statusLabel(order.status)}</AppText>
        </View>
        <View style={styles.headerSpacer} />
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
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 48 }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>{order.businessName.toUpperCase()}</AppText>
          <SerifText size={32} lineHeight={35}>
            {cancelled ? 'This order was' : 'Your order is'}{'\n'}
            <SerifText size={32} italic color={cancelled ? colors.danger : colors.accent}>
              {cancelled ? 'cancelled.' : `${statusLabel(order.status).toLowerCase()}.`}
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>{statusMessage(order.status, order.businessName)}</AppText>
          <AppText style={styles.placedAt}>Placed {formatWhen(order.createdAt)}</AppText>
        </View>

        {payment ? (
          <View style={styles.paymentCard}>
            <View style={styles.paymentHeader}>
              <AppText style={styles.cardEyebrow}>PAYMENT</AppText>
              <View
                style={[
                  styles.paymentPill,
                  paymentInfo.tone === 'accent' && styles.paymentPillAccent,
                  paymentInfo.tone === 'danger' && styles.paymentPillDanger,
                  paymentInfo.tone === 'amber' && styles.paymentPillAmber,
                ]}>
                <AppText style={styles.paymentPillText}>{paymentInfo.label}</AppText>
              </View>
            </View>

            <AppText style={styles.paymentAmount}>
              {formatMinor(payment.amountMinor, payment.currency)}
            </AppText>
            <AppText style={styles.paymentCopy}>{paymentMessage(payment)}</AppText>

            {reference ? (
              <View style={styles.paymentRefRow}>
                <AppText style={styles.paymentRefLabel}>TRANSACTION</AppText>
                <AppText style={styles.paymentRefValue} numberOfLines={1}>
                  {reference}
                </AppText>
              </View>
            ) : null}

            {paymentError ? <AppText style={styles.paymentError}>{paymentError}</AppText> : null}

            {canPay ? (
              <Button
                label={
                  canRetryPayment(payment)
                    ? `Retry payment · ${formatMinor(payment.amountMinor, payment.currency)}`
                    : `Pay ${formatMinor(payment.amountMinor, payment.currency)} securely`
                }
                icon="lock-closed"
                fullWidth
                loading={paying}
                disabled={paying}
                onPress={() => void startPayment()}
              />
            ) : null}

            {isCheckoutPending(payment) && !paying ? (
              <Button
                label="Refresh payment status"
                icon="refresh-outline"
                variant="secondary"
                fullWidth
                onPress={() => {
                  refreshOrderPayment(order.id)
                    .then(setPayment)
                    .catch(() => undefined);
                }}
              />
            ) : null}

            {canRefund ? (
              <Button
                label={refundActionLabel(payment)}
                icon="return-down-back"
                variant="secondary"
                fullWidth
                loading={refunding}
                disabled={refunding}
                onPress={() => void submitRefund()}
              />
            ) : null}

            {canPay ? (
              <AppText style={styles.paymentFine}>
                Secured by Razorpay · UPI, cards and netbanking. RADIUS never stores your card
                details.
              </AppText>
            ) : null}
            {!payment.gatewayConfigured && !cancelled ? (
              <AppText style={styles.paymentFine}>
                Pay at the table. This restaurant has not connected online payment yet.
              </AppText>
            ) : null}
          </View>
        ) : null}

        {!cancelled ? (
          <View style={styles.timeline}>
            {STEPS.map((entry, index) => {
              const done = index <= step;
              return (
                <View key={entry.key} style={styles.timelineRow}>
                  <View style={styles.timelineMarker}>
                    <View style={[styles.dot, done && styles.dotDone]}>
                      {done ? <Ionicons name="checkmark" size={9} color={colors.white} /> : null}
                    </View>
                    {index !== STEPS.length - 1 ? (
                      <View style={[styles.timelineLine, done && index < step && styles.lineDone]} />
                    ) : null}
                  </View>
                  <AppText style={[styles.timelineLabel, done && styles.timelineLabelDone]}>
                    {entry.label}
                  </AppText>
                </View>
              );
            })}
          </View>
        ) : null}

        <View style={styles.card}>
          <AppText style={styles.cardEyebrow}>ITEMS</AppText>
          {order.lines.map((line) => (
            <View key={line.id} style={styles.lineRow}>
              <AppText style={styles.lineQuantity}>{line.quantity}×</AppText>
              <View style={styles.lineCopy}>
                <AppText style={styles.lineName}>{line.name}</AppText>
                {line.note ? <AppText style={styles.lineNote}>{line.note}</AppText> : null}
              </View>
              <AppText style={styles.lineTotal}>
                {formatCost(line.unitPrice * line.quantity)}
              </AppText>
            </View>
          ))}

          {order.note ? (
            <View style={styles.orderNote}>
              <Ionicons name="chatbubble-ellipses-outline" size={13} color={colors.textMuted} />
              <AppText style={styles.orderNoteText}>{order.note}</AppText>
            </View>
          ) : null}

          <View style={styles.totalRow}>
            <AppText style={styles.totalLabel}>
              {pluralize(order.itemCount, 'item')} ·{' '}
              {order.paymentStatus === 'paid'
                ? 'paid'
                : order.paymentStatus === 'refunded'
                  ? 'refunded'
                  : 'pay at the table'}
            </AppText>
            <AppText style={styles.totalValue}>{formatCost(order.total)}</AppText>
          </View>
        </View>

        {order.cancellationReason ? (
          <View style={styles.cancelReason}>
            <AppText style={styles.cancelReasonLabel}>CANCELLATION</AppText>
            <AppText style={styles.cancelReasonText}>{order.cancellationReason}</AppText>
          </View>
        ) : null}

        {canCustomerCancel(order.status) ? (
          <Button
            label="Cancel this order"
            icon="close-circle-outline"
            variant="ghost"
            fullWidth
            onPress={() => setCancelOpen(true)}
            style={styles.cancelButton}
          />
        ) : null}

        <Button
          label="Back to your orders"
          variant="secondary"
          fullWidth
          onPress={() => router.replace('/me/orders')}
        />
      </ScrollView>

      <BottomSheet
        visible={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this order?"
        subtitle={order.reference}>
        <View style={styles.sheetBody}>
          <AppText style={styles.sheetText}>
            The kitchen will be told immediately. You can only cancel before the restaurant starts
            preparing your food.{order.paymentStatus === 'paid'
              ? ' Because this order is paid, cancelling it starts a full refund.'
              : ''}
          </AppText>
          <FormField
            label="Reason (optional)"
            placeholder="Changed my mind, wrong dish…"
            value={reason}
            onChangeText={setReason}
            maxLength={300}
            multiline
          />
          <Button
            label="Yes, cancel the order"
            variant="danger"
            fullWidth
            loading={cancelling}
            disabled={cancelling}
            onPress={() => void submitCancellation()}
          />
          <Button label="Keep the order" variant="secondary" fullWidth onPress={() => setCancelOpen(false)} />
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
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
  headerSpacer: {
    width: 40,
  },
  content: {
    paddingTop: 14,
    paddingHorizontal: spacing.lg,
    gap: 18,
  },
  hero: {
    gap: 8,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.7,
    color: colors.accent,
  },
  lede: {
    maxWidth: 380,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  placedAt: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  timeline: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  timelineMarker: {
    alignItems: 'center',
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotDone: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  timelineLine: {
    width: 1,
    height: 22,
    backgroundColor: colors.border,
  },
  lineDone: {
    backgroundColor: colors.accentBorder,
  },
  timelineLabel: {
    paddingTop: 1,
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textMuted,
  },
  timelineLabelDone: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 10,
  },
  cardEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.4,
    color: colors.textMuted,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  lineQuantity: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.accent,
    minWidth: 22,
  },
  lineCopy: {
    flex: 1,
    gap: 2,
  },
  lineName: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  lineNote: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  lineTotal: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  orderNote: {
    flexDirection: 'row',
    gap: 6,
    paddingTop: 6,
  },
  orderNoteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    color: colors.textMuted,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  totalLabel: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.textMuted,
  },
  totalValue: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  paymentCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 10,
  },
  paymentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  paymentPill: {
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  paymentPillAccent: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentFaint,
  },
  paymentPillDanger: {
    borderColor: 'rgba(255,107,107,0.28)',
    backgroundColor: colors.dangerSoft,
  },
  paymentPillAmber: {
    borderColor: 'rgba(255,184,74,0.28)',
    backgroundColor: colors.amberSoft,
  },
  paymentPillText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.8,
    color: colors.text,
  },
  paymentAmount: {
    fontFamily: fonts.bold,
    fontSize: 24,
    letterSpacing: -0.6,
    color: colors.text,
  },
  paymentCopy: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  paymentRefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  paymentRefLabel: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 1.1,
    color: colors.textMuted,
  },
  paymentRefValue: {
    flex: 1,
    textAlign: 'right',
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.textSecondary,
  },
  paymentError: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    lineHeight: 15,
    color: colors.danger,
  },
  paymentFine: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
  },
  cancelReason: {
    gap: 4,
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,107,107,0.24)',
    backgroundColor: colors.dangerSoft,
  },
  cancelReasonLabel: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 1.2,
    color: colors.danger,
  },
  cancelReasonText: {
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  cancelButton: {
    marginTop: 4,
  },
  sheetBody: {
    gap: 14,
    paddingBottom: 8,
  },
  sheetText: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
});
