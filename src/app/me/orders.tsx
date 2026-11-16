import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useToast } from '@/components/ui/Toast';
import { DEMO_ORDERS } from '@/data/account';
import { getBusiness } from '@/data/businesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { formatCost, pluralize } from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';

type Filter = 'all' | 'Collected' | 'Delivered';

export default function OrdersScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<Filter>('all');

  const visible = useMemo(
    () => (filter === 'all' ? DEMO_ORDERS : DEMO_ORDERS.filter((order) => order.status === filter)),
    [filter],
  );

  if (!ready) return null;

  const totalSpent = DEMO_ORDERS.reduce((sum, order) => sum + order.total, 0);
  const delivered = DEMO_ORDERS.filter((order) => order.status === 'Delivered').length;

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
          <AppText style={styles.headerHint}>DEMO HISTORY</AppText>
        </View>
        <IconButton
          icon="bag-handle-outline"
          size={40}
          variant="glass"
          accessibilityLabel="Browse places"
          onPress={() => router.push('/search')}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>COLLECTED & DELIVERED</AppText>
          <SerifText size={35} lineHeight={38}>
            The good things{'\n'}
            <SerifText size={35} italic color={colors.accent}>
              you brought home.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            A record of past bakery runs and coffee orders. Ordering is a demonstration — no payment
            was taken and nothing was prepared.
          </AppText>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryBlock}>
            <AppText style={styles.summaryValue}>{DEMO_ORDERS.length}</AppText>
            <AppText style={styles.summaryLabel}>ORDERS</AppText>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryBlock}>
            <AppText style={styles.summaryValue}>{formatCost(totalSpent)}</AppText>
            <AppText style={styles.summaryLabel}>SAMPLE SPEND</AppText>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryBlock}>
            <AppText style={styles.summaryValue}>{delivered}</AppText>
            <AppText style={styles.summaryLabel}>DELIVERED</AppText>
          </View>
        </View>

        <View style={styles.filterRow}>
          {(['all', 'Collected', 'Delivered'] as Filter[]).map((key) => (
            <Pressable
              key={key}
              onPress={() => setFilter(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: filter === key }}
              style={[styles.filterChip, filter === key && styles.filterChipActive]}>
              <AppText style={[styles.filterLabel, filter === key && { color: colors.white }]}>
                {key === 'all' ? 'All orders' : key}
              </AppText>
            </Pressable>
          ))}
        </View>

        {visible.length > 0 ? (
          <View style={styles.list}>
            {visible.map((order) => {
              const business = getBusiness(order.businessId);
              return (
                <ScalePressable
                  key={order.id}
                  scaleTo={0.99}
                  onPress={() =>
                    business
                      ? router.push({
                          pathname: '/business/[id]',
                          params: { id: business.id },
                        })
                      : showToast('This listing is no longer available')
                  }
                  style={styles.card}
                  accessibilityRole="button"
                  accessibilityLabel={`Order from ${order.businessName}`}>
                  <View style={styles.cardTop}>
                    <View style={styles.cardImageWrap}>
                      {business ? (
                        <Image source={business.cover} style={StyleSheet.absoluteFill} contentFit="cover" />
                      ) : null}
                    </View>
                    <View style={styles.cardCopy}>
                      <View style={styles.cardTitleRow}>
                        <AppText style={styles.businessName}>{order.businessName}</AppText>
                        <View
                          style={[
                            styles.statusPill,
                            order.status === 'Delivered' && styles.statusDelivered,
                          ]}>
                          <Ionicons
                            name={order.status === 'Delivered' ? 'bicycle-outline' : 'bag-check-outline'}
                            size={10}
                            color={order.status === 'Delivered' ? colors.blue : colors.accent}
                          />
                          <AppText
                            style={[
                              styles.statusText,
                              order.status === 'Delivered' && { color: colors.blue },
                            ]}>
                            {order.status.toUpperCase()}
                          </AppText>
                        </View>
                      </View>
                      <AppText style={styles.orderMeta}>
                        #{order.id.replace('order-', '')} · {order.dateLabel}
                      </AppText>
                      <AppText style={styles.items} numberOfLines={2}>
                        {order.items}
                      </AppText>
                    </View>
                  </View>

                  <View style={styles.receipt}>
                    <View style={styles.receiptDash} />
                    <View style={styles.receiptRow}>
                      <AppText style={styles.receiptLabel}>
                        {pluralize(order.items.split('·').length, 'item')}
                      </AppText>
                      <AppText style={styles.total}>{formatCost(order.total)}</AppText>
                    </View>
                  </View>

                  <View style={styles.cardFooter}>
                    <View style={styles.footerHint}>
                      <Ionicons name="flask-outline" size={12} color={colors.textMuted} />
                      <AppText style={styles.footerHintText}>Sample receipt · no charge</AppText>
                    </View>
                    <Button
                      label="Order again"
                      size="sm"
                      variant="secondary"
                      icon="refresh-outline"
                      onPress={() =>
                        showToast('Reordering is a demonstration — no order was placed')
                      }
                    />
                  </View>
                </ScalePressable>
              );
            })}
          </View>
        ) : (
          <EmptyState
            icon="receipt-outline"
            title="Nothing here yet"
            message={`No ${filter === 'all' ? '' : `${filter.toLowerCase()} `}demo orders in this filter.`}
            actionLabel="Show all orders"
            onAction={() => setFilter('all')}
            compact
          />
        )}

        <View style={styles.tip}>
          <View style={styles.tipIcon}>
            <Ionicons name="bag-handle-outline" size={17} color={colors.accent} />
          </View>
          <View style={styles.tipCopy}>
            <AppText style={styles.tipTitle}>Ordering is not connected</AppText>
            <AppText style={styles.tipText}>
              In a live build this would connect to each venue&apos;s own ordering or delivery provider.
              Here, the history is fixed sample data.
            </AppText>
          </View>
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Demonstration only. Orders, receipts and totals are static sample content. No payment
            method, kitchen or courier is involved.
          </AppText>
        </View>
      </ScrollView>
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
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.lg,
    marginTop: 22,
    paddingVertical: 16,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  summaryBlock: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  summaryValue: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  summaryLabel: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  summaryDivider: {
    width: 1,
    height: 28,
    backgroundColor: colors.border,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.lg,
    paddingTop: 20,
    paddingBottom: 16,
  },
  filterChip: {
    flex: 1,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  filterChipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  filterLabel: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  list: {
    paddingHorizontal: spacing.lg,
    gap: 13,
  },
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  cardTop: {
    flexDirection: 'row',
    gap: 12,
    padding: 12,
    paddingBottom: 11,
  },
  cardImageWrap: {
    width: 76,
    height: 88,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  cardCopy: {
    flex: 1,
    gap: 4,
    paddingTop: 2,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  businessName: {
    flex: 1,
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.24)',
    backgroundColor: colors.accentFaint,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  statusDelivered: {
    borderColor: 'rgba(138,180,255,0.24)',
    backgroundColor: 'rgba(138,180,255,0.08)',
  },
  statusText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.7,
    color: colors.accent,
  },
  orderMeta: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  items: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
    color: colors.textSecondary,
  },
  receipt: {
    paddingHorizontal: 13,
  },
  receiptDash: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  receiptLabel: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  total: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: 12,
    paddingTop: 10,
    backgroundColor: colors.surfaceSoft,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerHint: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  footerHintText: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  tip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginHorizontal: spacing.lg,
    marginTop: 24,
    padding: 13,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.2)',
    backgroundColor: colors.accentFaint,
  },
  tipIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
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
    fontSize: 11.5,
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
});
