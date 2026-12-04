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
import { fetchOrderMenu, placeFoodOrder } from '@/lib/orderApi';
import {
  adjustDishQuantity,
  addToCart,
  cartLineKey,
  cartQuantityFor,
  cartTotals,
  clampQuantity,
  newOrderToken,
  setCartQuantity,
  validateCart,
  type CartLine,
  type OrderMenuItem,
  type OrderMenuSection,
} from '@/lib/orderModel';
import { usePublicBusiness } from '@/lib/usePublicBusiness';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { formatCost, pluralize } from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';

export default function OrderMenuScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth(id ? `/order/${id}` : undefined);
  const { showToast } = useToast();
  const { real, business } = usePublicBusiness(id);

  const [sections, setSections] = useState<OrderMenuSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selected, setSelected] = useState<OrderMenuItem | null>(null);
  const [draftQuantity, setDraftQuantity] = useState(1);
  const [draftNote, setDraftNote] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [orderNote, setOrderNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [token] = useState(() => newOrderToken());

  const load = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (!id) return;
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      try {
        const menu = await fetchOrderMenu(id);
        setSections(menu);
        setError(null);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load this menu');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id],
  );

  useEffect(() => {
    if (!ready || !id || !real) return;
    let alive = true;
    fetchOrderMenu(id)
      .then((menu) => {
        if (!alive) return;
        setSections(menu);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (alive) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load this menu');
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ready, id, real]);

  const totals = useMemo(() => cartTotals(cart), [cart]);

  if (!ready) return null;

  if (!real) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 70, paddingHorizontal: spacing.lg }]}>
        <EmptyState
          icon="restaurant-outline"
          title="Ordering is not open here"
          message="This listing does not take dine-in orders through RADIUS yet."
          actionLabel="Explore"
          onAction={() => router.replace('/')}
        />
      </View>
    );
  }

  const openItem = (item: OrderMenuItem) => {
    if (!item.available) {
      showToast(`${item.name} is unavailable right now`);
      return;
    }
    setSelected(item);
    setDraftQuantity(1);
    setDraftNote('');
  };

  const addSelected = () => {
    if (!selected) return;
    setCart((current) =>
      addToCart(current, selected, { quantity: draftQuantity, note: draftNote }),
    );
    setSelected(null);
    setDraftNote('');
    setDraftQuantity(1);
  };

  const submit = async () => {
    if (!id) return;
    const problem = validateCart(cart, sections);
    if (problem) {
      showToast(problem);
      return;
    }
    setSubmitting(true);
    try {
      const placed = await placeFoodOrder({
        businessId: id,
        lines: cart,
        note: orderNote,
        clientToken: token,
      });
      setCart([]);
      setReviewOpen(false);
      setOrderNote('');
      showToast(
        placed.duplicate ? 'This order was already sent' : 'Order sent to the kitchen',
        'success',
      );
      router.replace({
        pathname: '/orders/[id]',
        params: { id: placed.id, pay: '1' },
      });
    } catch (submitError) {
      const message =
        submitError instanceof Error ? submitError.message : 'Could not send your order';
      showToast(message);
      // A dish may have sold out between loading the menu and sending it.
      if (/unavailable|no longer on this menu/i.test(message)) void load('refresh');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton
          icon="arrow-back"
          size={40}
          variant="dark"
          accessibilityLabel="Close ordering"
          onPress={() => router.back()}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">Order at the table</AppText>
          <AppText style={styles.headerHint}>
            {business?.name?.toUpperCase() ?? 'DINE-IN ORDER'}
          </AppText>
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
        contentContainerStyle={[
          styles.content,
          { paddingBottom: (cart.length > 0 ? 128 : 48) + insets.bottom },
        ]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>DINE-IN</AppText>
          <SerifText size={33} lineHeight={36}>
            Read the menu,{'\n'}
            <SerifText size={33} italic color={colors.accent}>
              then order.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            {business?.name
              ? `${business.name} prepares your order in-house. Send it to the kitchen, then pay securely in RADIUS or at the table.`
              : 'Orders are prepared in-house. Send it to the kitchen, then pay securely in RADIUS or at the table.'}
          </AppText>
        </View>

        {loading ? (
          <View style={styles.centerBlock}>
            <ActivityIndicator color={colors.accent} />
            <AppText style={styles.mutedHint}>Loading the menu…</AppText>
          </View>
        ) : error ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="The menu did not load"
            message={error}
            actionLabel="Try again"
            onAction={() => void load('refresh')}
            compact
          />
        ) : sections.length === 0 ? (
          <EmptyState
            icon="restaurant-outline"
            title="No dishes published"
            message="This restaurant has not published a menu for ordering yet."
            compact
          />
        ) : (
          sections.map((section) => (
            <View key={section.id} style={styles.section}>
              <View style={styles.sectionHeader}>
                <AppText style={styles.sectionTitle}>{section.title}</AppText>
                <AppText style={styles.sectionCount}>{section.items.length} dishes</AppText>
              </View>
              {section.description ? (
                <AppText style={styles.sectionDescription}>{section.description}</AppText>
              ) : null}

              {section.items.map((item, index) => {
                const quantity = cartQuantityFor(cart, item.id);
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => openItem(item)}
                    accessibilityRole="button"
                    accessibilityLabel={
                      item.available ? `Add ${item.name}` : `${item.name} is unavailable`
                    }
                    style={({ pressed }) => [
                      styles.itemRow,
                      index !== section.items.length - 1 && styles.itemRowBorder,
                      pressed && styles.itemRowPressed,
                      !item.available && styles.itemUnavailable,
                    ]}>
                    <View style={styles.itemCopy}>
                      <View style={styles.itemNameRow}>
                        <AppText style={styles.itemName}>{item.name}</AppText>
                        {item.signature ? (
                          <Ionicons name="star" size={10} color={colors.accentAmber} />
                        ) : null}
                      </View>
                      {item.description ? (
                        <AppText style={styles.itemDescription} numberOfLines={2}>
                          {item.description}
                        </AppText>
                      ) : null}
                      <AppText style={styles.itemPrice}>{formatCost(item.price)}</AppText>
                      {!item.available ? (
                        <AppText style={styles.unavailableText}>UNAVAILABLE TODAY</AppText>
                      ) : null}
                    </View>

                    {item.available ? (
                      quantity > 0 ? (
                        <View style={styles.stepper}>
                          <IconButton
                            icon="remove"
                            size={30}
                            variant="dark"
                            iconSize={15}
                            accessibilityLabel={`One fewer ${item.name}`}
                            onPress={() =>
                              setCart((current) =>
                                adjustDishQuantity(current, item, -1),
                              )
                            }
                          />
                          <AppText style={styles.stepperValue}>{quantity}</AppText>
                          <IconButton
                            icon="add"
                            size={30}
                            variant="accent"
                            iconSize={15}
                            accessibilityLabel={`One more ${item.name}`}
                            onPress={() =>
                              setCart((current) =>
                                adjustDishQuantity(current, item, 1),
                              )
                            }
                          />
                        </View>
                      ) : (
                        <View style={styles.addPill}>
                          <Ionicons name="add" size={13} color={colors.accent} />
                          <AppText style={styles.addPillText}>ADD</AppText>
                        </View>
                      )
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ))
        )}

        {sections.length > 0 ? (
          <View style={styles.note}>
            <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
            <AppText style={styles.noteText}>
              Prices come from the venue&apos;s published menu. Unavailable dishes cannot be added.
            </AppText>
          </View>
        ) : null}
      </ScrollView>

      {cart.length > 0 ? (
        <View style={[styles.cartBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.cartCopy}>
            <AppText style={styles.cartLabel}>
              {pluralize(totals.itemCount, 'item')} · {pluralize(cart.length, 'line')}
            </AppText>
            <AppText style={styles.cartTotal}>{formatCost(totals.total)}</AppText>
          </View>
          <Button
            label="Review order"
            icon="arrow-forward"
            onPress={() => setReviewOpen(true)}
            style={styles.cartButton}
          />
        </View>
      ) : null}

      <BottomSheet
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.name}
        subtitle={selected ? formatCost(selected.price) : undefined}>
        {selected ? (
          <View style={styles.sheetBody}>
            {selected.description ? (
              <AppText style={styles.sheetDescription}>{selected.description}</AppText>
            ) : null}

            <View style={styles.sheetRow}>
              <AppText style={styles.sheetLabel}>Quantity</AppText>
              <View style={styles.sheetStepper}>
                <IconButton
                  icon="remove"
                  size={36}
                  variant="dark"
                  iconSize={16}
                  accessibilityLabel="Fewer"
                  onPress={() => setDraftQuantity((current) => clampQuantity(current - 1))}
                />
                <AppText style={styles.sheetQuantity}>{draftQuantity}</AppText>
                <IconButton
                  icon="add"
                  size={36}
                  variant="accent"
                  iconSize={16}
                  accessibilityLabel="More"
                  onPress={() => setDraftQuantity((current) => Math.min(20, current + 1))}
                />
              </View>
            </View>

            <FormField
              label="Kitchen note (optional)"
              placeholder="No onion, extra spicy, allergy notes…"
              value={draftNote}
              onChangeText={setDraftNote}
              maxLength={140}
              multiline
            />

            <Button
              label={`Add to order · ${formatCost(selected.price * draftQuantity)}`}
              icon="add"
              fullWidth
              onPress={addSelected}
            />
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Your order"
        subtitle={business?.name ?? undefined}
        fullHeight>
        <View style={styles.sheetBody}>
          <ScrollView showsVerticalScrollIndicator={false} style={styles.reviewScroll}>
            {cart.map((line) => {
              const key = cartLineKey(line.menuItemId, line.note);
              return (
                <View key={key} style={styles.reviewLine}>
                  <View style={styles.reviewCopy}>
                    <AppText style={styles.reviewName}>{line.name}</AppText>
                    {line.note ? <AppText style={styles.reviewNote}>{line.note}</AppText> : null}
                    <AppText style={styles.reviewPrice}>
                      {formatCost(line.price)} each
                    </AppText>
                  </View>
                  <View style={styles.reviewStepper}>
                    <IconButton
                      icon="remove"
                      size={30}
                      variant="dark"
                      iconSize={15}
                      accessibilityLabel={`Remove one ${line.name}`}
                      onPress={() =>
                        setCart((current) => setCartQuantity(current, key, line.quantity - 1))
                      }
                    />
                    <AppText style={styles.reviewQuantity}>{line.quantity}</AppText>
                    <IconButton
                      icon="add"
                      size={30}
                      variant="accent"
                      iconSize={15}
                      accessibilityLabel={`Add one ${line.name}`}
                      onPress={() =>
                        setCart((current) => setCartQuantity(current, key, line.quantity + 1))
                      }
                    />
                  </View>
                  <AppText style={styles.reviewLineTotal}>
                    {formatCost(line.price * line.quantity)}
                  </AppText>
                </View>
              );
            })}

            <FormField
              label="Order note (optional)"
              placeholder="Anything the kitchen should know for the whole order"
              value={orderNote}
              onChangeText={setOrderNote}
              maxLength={500}
              multiline
            />

            <View style={styles.totalRow}>
              <AppText style={styles.totalLabel}>{pluralize(totals.itemCount, 'item')}</AppText>
              <AppText style={styles.totalValue}>{formatCost(totals.total)}</AppText>
            </View>
            <AppText style={styles.payNote}>
              Sending the order does not charge you. The next screen opens Razorpay&apos;s secure
              checkout, and the order is only marked paid after the payment is verified.
            </AppText>
          </ScrollView>

          <Button
            label="Send order to kitchen"
            icon="send"
            fullWidth
            loading={submitting}
            disabled={submitting || cart.length === 0}
            onPress={() => void submit()}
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
    paddingTop: 12,
  },
  hero: {
    paddingHorizontal: spacing.lg,
    marginBottom: 8,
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
  centerBlock: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 48,
  },
  mutedHint: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textMuted,
  },
  section: {
    marginHorizontal: spacing.lg,
    marginTop: 22,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
  },
  sectionTitle: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  sectionCount: {
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
  sectionDescription: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
    color: colors.textMuted,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  itemRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  itemRowPressed: {
    backgroundColor: colors.surfaceSoft,
  },
  itemUnavailable: {
    opacity: 0.5,
  },
  itemCopy: {
    flex: 1,
    gap: 3,
  },
  itemNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  itemName: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.text,
  },
  itemDescription: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 14,
    color: colors.textMuted,
  },
  itemPrice: {
    fontFamily: fonts.bold,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  unavailableText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.danger,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperValue: {
    minWidth: 14,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.text,
  },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentFaint,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  addPillText: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 0.7,
    color: colors.accent,
  },
  note: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 22,
  },
  noteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
  cartBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  cartCopy: {
    flex: 1,
    gap: 2,
  },
  cartLabel: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  cartTotal: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  cartButton: {
    minWidth: 160,
  },
  sheetBody: {
    gap: 14,
    paddingBottom: 8,
  },
  sheetDescription: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetLabel: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  sheetStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sheetQuantity: {
    minWidth: 18,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.text,
  },
  reviewScroll: {
    maxHeight: 420,
  },
  reviewLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  reviewCopy: {
    flex: 1,
    gap: 2,
  },
  reviewName: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  reviewNote: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  reviewPrice: {
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
  reviewStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reviewQuantity: {
    minWidth: 12,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  reviewLineTotal: {
    minWidth: 62,
    textAlign: 'right',
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
  },
  totalLabel: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textMuted,
  },
  totalValue: {
    fontFamily: fonts.bold,
    fontSize: 18,
    color: colors.text,
  },
  payNote: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
});
