import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { useToast } from '@/components/ui/Toast';
import { advanceFoodOrder, fetchVenueFoodOrders } from '@/lib/orderApi';
import {
  isOrderActive,
  nextStaffActions,
  statusLabel,
  statusTone,
  type FoodOrder,
  type FoodOrderStatus,
} from '@/lib/orderModel';
import { paymentBadge } from '@/lib/paymentModel';
import { useMyBusinesses } from '@/lib/useBusinesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { formatCost, pluralize } from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';

type Tab = 'new' | 'cooking' | 'ready' | 'history';

const TABS: { key: Tab; label: string; matches: FoodOrderStatus[] }[] = [
  { key: 'new', label: 'New', matches: ['placed'] },
  { key: 'cooking', label: 'Kitchen', matches: ['accepted', 'preparing'] },
  { key: 'ready', label: 'Ready', matches: ['ready'] },
  { key: 'history', label: 'History', matches: ['completed', 'cancelled'] },
];

function formatWhen(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
  });
}

export default function BusinessOrdersScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth('/business/orders');
  const { id: routeId } = useLocalSearchParams<{ id?: string }>();
  const { status: businessStatus, businesses } = useMyBusinesses();
  const { showToast } = useToast();

  const business = businesses.find((venue) => venue.id === routeId) ?? businesses[0] ?? null;

  const [tab, setTab] = useState<Tab>('new');
  const [orders, setOrders] = useState<FoodOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<FoodOrder | null>(null);

  const activeRef = useRef(true);

  const load = useCallback(
    async (mode: 'initial' | 'refresh' | 'silent' = 'initial') => {
      if (!business) return;
      if (mode === 'refresh') setRefreshing(true);
      if (mode === 'initial') setLoading(true);
      try {
        const rows = await fetchVenueFoodOrders(business.id);
        setOrders(rows);
        setError(null);
      } catch (loadError) {
        if (mode !== 'silent') {
          setError(loadError instanceof Error ? loadError.message : 'Could not load orders');
        }
      } finally {
        if (mode !== 'silent') {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [business],
  );

  useEffect(() => {
    if (!ready || !business) return;
    let alive = true;
    fetchVenueFoodOrders(business.id)
      .then((rows) => {
        if (!alive) return;
        setOrders(rows);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (alive) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load orders');
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ready, business]);

  useEffect(() => {
    activeRef.current = orders.some((order) => isOrderActive(order.status));
  }, [orders]);

  useEffect(() => {
    if (!ready || !business) return;
    const timer = setInterval(() => {
      if (activeRef.current) void load('silent');
    }, 15000);
    return () => clearInterval(timer);
  }, [ready, business, load]);

  const counts = useMemo(() => {
    const map: Record<Tab, number> = { new: 0, cooking: 0, ready: 0, history: 0 };
    for (const order of orders) {
      for (const entry of TABS) {
        if (entry.matches.includes(order.status)) map[entry.key] += 1;
      }
    }
    return map;
  }, [orders]);

  const visible = useMemo(() => {
    const entry = TABS.find((item) => item.key === tab);
    if (!entry) return orders;
    return orders.filter((order) => entry.matches.includes(order.status));
  }, [orders, tab]);

  const act = async (order: FoodOrder, status: Exclude<FoodOrderStatus, 'placed'>) => {
    setBusyId(order.id);
    try {
      await advanceFoodOrder(order.id, status);
      setOrders((current) =>
        current.map((row) => (row.id === order.id ? { ...row, status } : row)),
      );
      showToast(`Order ${order.reference} marked ${statusLabel(status).toLowerCase()}`, 'success');
      await load('silent');
    } catch (actionError) {
      showToast(
        actionError instanceof Error ? actionError.message : 'Could not update this order',
      );
      await load('silent');
    } finally {
      setBusyId(null);
      setCancelTarget(null);
    }
  };

  if (!ready) return null;

  if (businessStatus === 'loading') {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (!business) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 70, paddingHorizontal: spacing.lg }]}>
        <EmptyState
          icon="storefront-outline"
          title="No venue yet"
          message="Create your business listing first, then incoming orders appear here."
          actionLabel="Manage business"
          onAction={() => router.replace('/business/manage')}
        />
      </View>
    );
  }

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
          <AppText variant="title">Orders</AppText>
          <AppText style={styles.headerHint}>{business.name.toUpperCase()}</AppText>
        </View>
        <IconButton
          icon="refresh-outline"
          size={40}
          variant="glass"
          accessibilityLabel="Refresh orders"
          onPress={() => void load('refresh')}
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
          <AppText style={styles.eyebrow}>DINE-IN KITCHEN</AppText>
          <SerifText size={33} lineHeight={36}>
            Incoming orders,{'\n'}
            <SerifText size={33} italic color={colors.accent}>
              in the order they arrive.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Accept, prepare and hand over. The customer sees each change immediately.
          </AppText>
        </View>

        <View style={styles.tabRow}>
          {TABS.map((entry) => (
            <View
              key={entry.key}
              style={[styles.tabChip, tab === entry.key && styles.tabChipActive]}>
              <Button
                label={counts[entry.key] > 0 ? `${entry.label} ${counts[entry.key]}` : entry.label}
                size="sm"
                variant={tab === entry.key ? 'primary' : 'ghost'}
                onPress={() => setTab(entry.key)}
                style={styles.tabButton}
              />
            </View>
          ))}
        </View>

        {loading ? (
          <View style={styles.centerBlock}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : error ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Orders did not load"
            message={error}
            actionLabel="Try again"
            onAction={() => void load('initial')}
            compact
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon="receipt-outline"
            title={tab === 'new' ? 'No new orders' : 'Nothing here'}
            message={
              tab === 'new'
                ? 'New dine-in orders appear here as soon as a customer sends them.'
                : 'Orders move here as you work through the kitchen queue.'
            }
            compact
          />
        ) : (
          <View style={styles.list}>
            {visible.map((order) => {
              const actions = nextStaffActions(order.status);
              const busy = busyId === order.id;
              const pay = paymentBadge({
                paymentStatus: order.paymentStatus,
                refundStatus: order.refundStatus,
                orderStatus: order.status,
              });
              return (
                <View key={order.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={styles.cardTitleRow}>
                      <AppText style={styles.reference}>{order.reference}</AppText>
                      <View style={styles.badges}>
                        <View
                          style={[
                            styles.statusPill,
                            statusTone(order.status) === 'accent' && styles.statusAccent,
                            statusTone(order.status) === 'danger' && styles.statusDanger,
                          ]}>
                          <AppText style={styles.statusText}>{statusLabel(order.status)}</AppText>
                        </View>
                        <View
                          style={[
                            styles.payPill,
                            pay.tone === 'accent' && styles.payPillAccent,
                            pay.tone === 'danger' && styles.payPillDanger,
                            pay.tone === 'amber' && styles.payPillAmber,
                          ]}>
                          <AppText style={styles.payPillText}>{pay.label}</AppText>
                        </View>
                      </View>
                    </View>
                    <AppText style={styles.cardMeta}>
                      {formatWhen(order.createdAt)} · {pluralize(order.itemCount, 'item')}
                    </AppText>
                    {order.paymentStatus === 'paid' || order.refundStatus !== 'none' ? (
                      <AppText style={styles.paymentMeta}>
                        {order.paymentStatus === 'paid'
                          ? `Paid ${formatCost(order.total)}${
                              order.paymentReference ? ` · ${order.paymentReference}` : ''
                            }`
                          : order.paymentStatus === 'refunded'
                            ? `Refunded ${formatCost(order.refundedAmount)}`
                            : 'Refund in progress'}
                      </AppText>
                    ) : (
                      <AppText style={styles.paymentMeta}>
                        Not paid online — collect at the table or wait for a verified payment.
                      </AppText>
                    )}
                  </View>

                  <View style={styles.lines}>
                    {order.lines.map((line) => (
                      <View key={line.id} style={styles.lineRow}>
                        <AppText style={styles.lineQuantity}>{line.quantity}×</AppText>
                        <View style={styles.lineCopy}>
                          <AppText style={styles.lineName}>{line.name}</AppText>
                          {line.note ? <AppText style={styles.lineNote}>{line.note}</AppText> : null}
                        </View>
                      </View>
                    ))}
                  </View>

                  {order.note ? (
                    <View style={styles.orderNote}>
                      <Ionicons
                        name="chatbubble-ellipses-outline"
                        size={12}
                        color={colors.textMuted}
                      />
                      <AppText style={styles.orderNoteText}>{order.note}</AppText>
                    </View>
                  ) : null}

                  <View style={styles.cardFooter}>
                    <AppText style={styles.total}>{formatCost(order.total)}</AppText>
                    <View style={styles.actions}>
                      {actions.map((action) => (
                        <Button
                          key={action.status}
                          label={action.label}
                          size="sm"
                          variant={action.tone}
                          loading={busy}
                          disabled={busy}
                          onPress={() => {
                            if (action.status === 'cancelled') setCancelTarget(order);
                            else void act(order, action.status);
                          }}
                        />
                      ))}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <View style={styles.hint}>
          <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.hintText}>
            Dine-in only. Payments are verified server-side by Razorpay; this board is read-only
            for payment state, so an order can never be marked paid by hand. Cancelling a paid
            order starts a full refund.
          </AppText>
        </View>
      </ScrollView>

      <BottomSheet
        visible={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel this order?"
        subtitle={cancelTarget?.reference}>
        <View style={styles.sheetBody}>
          <AppText style={styles.sheetText}>
            The customer is notified immediately with a cancellation reason. This cannot be undone.
          </AppText>
          <Button
            label="Cancel the order"
            variant="danger"
            fullWidth
            loading={Boolean(busyId)}
            disabled={Boolean(busyId)}
            onPress={() => {
              if (cancelTarget) void act(cancelTarget, 'cancelled');
            }}
          />
          <Button
            label="Keep the order"
            variant="secondary"
            fullWidth
            onPress={() => setCancelTarget(null)}
          />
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
    maxWidth: 380,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingTop: 20,
    paddingBottom: 16,
  },
  tabChip: {
    flex: 1,
  },
  tabChipActive: {},
  tabButton: {
    width: '100%',
  },
  centerBlock: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  list: {
    paddingHorizontal: spacing.lg,
    gap: 12,
  },
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  cardTop: {
    gap: 4,
    padding: 14,
    paddingBottom: 10,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reference: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  payPill: {
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  payPillAccent: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentFaint,
  },
  payPillDanger: {
    borderColor: 'rgba(255,107,107,0.28)',
    backgroundColor: colors.dangerSoft,
  },
  payPillAmber: {
    borderColor: 'rgba(255,184,74,0.28)',
    backgroundColor: colors.amberSoft,
  },
  payPillText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.8,
    color: colors.text,
  },
  paymentMeta: {
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
  statusPill: {
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,184,74,0.28)',
    backgroundColor: colors.amberSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusAccent: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentFaint,
  },
  statusDanger: {
    borderColor: 'rgba(255,107,107,0.28)',
    backgroundColor: colors.dangerSoft,
  },
  statusText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.8,
    color: colors.text,
  },
  cardMeta: {
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
  lines: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    gap: 6,
  },
  lineRow: {
    flexDirection: 'row',
    gap: 8,
  },
  lineQuantity: {
    minWidth: 20,
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.accent,
  },
  lineCopy: {
    flex: 1,
  },
  lineName: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.text,
  },
  lineNote: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  orderNote: {
    flexDirection: 'row',
    gap: 6,
    marginHorizontal: 14,
    marginBottom: 10,
    padding: 9,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSoft,
  },
  orderNoteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textSecondary,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 12,
    backgroundColor: colors.surfaceSoft,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  total: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  hint: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 22,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  hintText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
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
