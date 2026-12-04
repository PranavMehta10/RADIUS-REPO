import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { useToast } from '@/components/ui/Toast';
import { EMPTY_COVER } from '@/lib/businessModel';
import {
  beginTicketOrder,
  confirmTicketOrder,
  fetchEventDetail,
  refreshTicketOrder,
  waitForTicketCheckout,
  waitForTickets,
} from '@/lib/eventApi';
import {
  canSelectTier,
  clampQuantity,
  eventKindLabel,
  formatEventDate,
  formatMoney,
  isFreeTier,
  maxQuantityFor,
  remainingTickets,
  sortTicketTypes,
  ticketOrderPhase,
  ticketTypeState,
  type EventDetail,
  type TicketTypeOption,
} from '@/lib/eventModel';
import { newOrderToken } from '@/lib/orderModel';
import { parsePaymentCallback } from '@/lib/paymentModel';
import { colors, fonts, radii, spacing } from '@/theme';

const CALLBACK_SCHEME = 'radius://payment/callback';

export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTierId, setSelectedTierId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const detail = await fetchEventDetail(id);
      setEvent(detail);
      setError(detail ? null : 'This event could not be found.');
      if (detail) {
        const sellable = sortTicketTypes(detail.ticketTypes).find((tier) => canSelectTier(tier));
        setSelectedTierId((current) => current ?? sellable?.id ?? null);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load this event');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const tiers = useMemo(
    () => (event ? sortTicketTypes(event.ticketTypes) : []),
    [event],
  );
  const selectedTier: TicketTypeOption | null =
    tiers.find((tier) => tier.id === selectedTierId) ?? null;

  useEffect(() => {
    if (!selectedTier) return;
    setQuantity((current) => clampQuantity(current, selectedTier));
  }, [selectedTier]);

  const startBooking = async () => {
    if (!event || !selectedTier) return;
    if (!contactName.trim()) {
      setBookingError('Add the name the tickets should be under.');
      return;
    }

    setBooking(true);
    setBookingError(null);
    try {
      const started = await beginTicketOrder({
        eventId: event.id,
        ticketTypeId: selectedTier.id,
        quantity,
        clientToken: newOrderToken(),
        contactName,
        contactEmail,
      });

      if (started.paymentStatus === 'paid') {
        showToast('Your tickets are ready', 'success');
        router.push({ pathname: '/tickets/[id]', params: { id: started.orderId } });
        return;
      }

      if (!started.gatewayConfigured) {
        throw new Error(
          'Online ticket payment is not available yet. Nothing has been charged — try a free ticket or pay at the venue if the organiser allows it.',
        );
      }

      if (ticketOrderPhase(started) === 'failed') {
        throw new Error(started.failureReason ?? 'The checkout could not be started');
      }

      const ready = started.checkoutUrl ? started : await waitForTicketCheckout(started.orderId);
      const checkoutUrl = ready.checkoutUrl;
      if (!checkoutUrl) {
        throw new Error(ready.failureReason ?? 'The payment page could not be opened. Try again.');
      }

      let callbackUrl: string | null = null;
      if (Platform.OS === 'web') {
        await WebBrowser.openBrowserAsync(checkoutUrl);
      } else {
        const result = await WebBrowser.openAuthSessionAsync(checkoutUrl, CALLBACK_SCHEME);
        if (result.type === 'success') callbackUrl = result.url;
      }

      if (callbackUrl) {
        const params = parsePaymentCallback(callbackUrl);
        if (params) {
          try {
            await confirmTicketOrder(ready.orderId, params);
          } catch (confirmError) {
            setBookingError(
              confirmError instanceof Error
                ? confirmError.message
                : 'That payment could not be verified',
            );
          }
        }
      }

      const settled = await waitForTickets(ready.orderId);
      if (settled.paymentStatus === 'paid') {
        showToast('Payment received — tickets issued', 'success');
        router.push({ pathname: '/tickets/[id]', params: { id: settled.orderId } });
        return;
      }

      router.push({ pathname: '/tickets/[id]', params: { id: settled.orderId } });
    } catch (bookError) {
      const message =
        bookError instanceof Error ? bookError.message : 'Tickets could not be booked';
      setBookingError(message);
      showToast(message);
      if (/sign in/i.test(message)) router.push('/auth');
    } finally {
      setBooking(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (!event) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 70 }]}>
        <EmptyState
          icon="calendar-outline"
          title="Event not found"
          message={error ?? 'This event is no longer available.'}
          actionLabel="Browse events"
          onAction={() => router.replace('/events')}
        />
      </View>
    );
  }

  const free = selectedTier ? isFreeTier(selectedTier) : false;
  const maxQuantity = selectedTier ? maxQuantityFor(selectedTier) : 0;
  const total = selectedTier ? Number(selectedTier.price) * quantity : 0;
  const soldOut = tiers.length > 0 && tiers.every((tier) => !canSelectTier(tier));

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <View style={styles.hero}>
          <Image
            source={event.coverUrl ? { uri: event.coverUrl } : EMPTY_COVER}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={300}
          />
          <LinearGradient
            colors={['rgba(8,8,8,0.35)', 'rgba(6,4,5,0.72)', colors.background]}
            locations={[0, 0.55, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.heroTop, { paddingTop: insets.top + 4 }]}>
            <IconButton
              icon="arrow-back"
              size={40}
              variant="glass"
              accessibilityLabel="Go back"
              onPress={() => router.back()}
            />
            <IconButton
              icon="ticket-outline"
              size={40}
              variant="glass"
              accessibilityLabel="My tickets"
              onPress={() => router.push('/me/tickets')}
            />
          </View>
          <View style={styles.heroBody}>
            <View style={styles.kindPill}>
              <View style={styles.kindDot} />
              <AppText style={styles.kindText}>{eventKindLabel(event.eventType).toUpperCase()}</AppText>
              {event.ageLimit ? (
                <AppText style={styles.kindText}>· {event.ageLimit}+</AppText>
              ) : null}
            </View>
            <SerifText size={36} lineHeight={38} style={styles.title}>
              {event.title}
            </SerifText>
            <View style={styles.metaRow}>
              <Ionicons name="calendar-outline" size={13} color={colors.accent} />
              <AppText style={styles.metaText}>
                {formatEventDate(event.startsAt, event.timezone)}
              </AppText>
            </View>
            <View style={styles.metaRow}>
              <Ionicons name="location-outline" size={13} color={colors.accent} />
              <AppText style={styles.metaText} numberOfLines={2}>
                {event.venueName}
                {event.address ? ` · ${event.address}` : ''}
              </AppText>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          {event.description ? (
            <View style={styles.card}>
              <AppText style={styles.cardEyebrow}>ABOUT</AppText>
              <AppText style={styles.description}>{event.description}</AppText>
              <AppText style={styles.organiser}>By {event.organiserName}</AppText>
            </View>
          ) : null}

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <AppText style={styles.cardEyebrow}>TICKETS</AppText>
              {soldOut ? <AppText style={styles.soldOut}>SOLD OUT</AppText> : null}
            </View>

            {tiers.length === 0 ? (
              <AppText style={styles.hint}>
                Tickets are not on sale yet. Check back soon.
              </AppText>
            ) : null}

            {tiers.map((tier) => {
              const state = ticketTypeState(tier);
              const selectable = canSelectTier(tier);
              const active = tier.id === selectedTierId;
              return (
                <Pressable
                  key={tier.id}
                  disabled={!selectable}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, disabled: !selectable }}
                  onPress={() => {
                    setSelectedTierId(tier.id);
                    setQuantity((current) => clampQuantity(current, tier));
                  }}
                  style={[
                    styles.tier,
                    active && styles.tierActive,
                    !selectable && styles.tierDisabled,
                  ]}>
                  <View style={styles.tierCopy}>
                    <View style={styles.tierNameRow}>
                      <AppText style={styles.tierName}>{tier.name}</AppText>
                      {active ? (
                        <Ionicons name="checkmark-circle" size={15} color={colors.accent} />
                      ) : null}
                    </View>
                    {tier.description ? (
                      <AppText style={styles.tierDescription}>{tier.description}</AppText>
                    ) : null}
                    <AppText style={styles.tierMeta}>
                      {state === 'sold_out'
                        ? 'Sold out'
                        : state === 'not_started'
                          ? 'Sales open soon'
                          : state === 'ended'
                            ? 'Sales closed'
                            : state === 'inactive'
                              ? 'Not on sale'
                              : `${remainingTickets(tier)} left`}
                    </AppText>
                  </View>
                  <AppText style={styles.tierPrice}>
                    {isFreeTier(tier) ? 'Free' : formatMoney(tier.price, tier.currency)}
                  </AppText>
                </Pressable>
              );
            })}

            {selectedTier ? (
              <>
                <View style={styles.quantityRow}>
                  <AppText style={styles.quantityLabel}>Quantity</AppText>
                  <View style={styles.stepper}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="One ticket fewer"
                      disabled={quantity <= 1}
                      onPress={() => setQuantity((current) => Math.max(1, current - 1))}
                      style={[styles.stepperButton, quantity <= 1 && styles.stepperDisabled]}>
                      <Ionicons name="remove" size={16} color={colors.text} />
                    </Pressable>
                    <AppText style={styles.stepperValue}>{quantity}</AppText>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="One ticket more"
                      disabled={quantity >= maxQuantity}
                      onPress={() => setQuantity((current) => Math.min(maxQuantity, current + 1))}
                      style={[
                        styles.stepperButton,
                        quantity >= maxQuantity && styles.stepperDisabled,
                      ]}>
                      <Ionicons name="add" size={16} color={colors.text} />
                    </Pressable>
                  </View>
                </View>

                <FormField
                  label="Tickets under the name of"
                  placeholder="Your full name"
                  value={contactName}
                  onChangeText={setContactName}
                  maxLength={120}
                  autoCapitalize="words"
                />
                <FormField
                  label="Email for the confirmation (optional)"
                  placeholder="you@example.com"
                  value={contactEmail}
                  onChangeText={setContactEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  maxLength={200}
                />

                {bookingError ? <AppText style={styles.error}>{bookingError}</AppText> : null}

                <Button
                  label={
                    free
                      ? `Register ${quantity} ticket${quantity === 1 ? '' : 's'}`
                      : `Pay ${formatMoney(total, selectedTier.currency)} securely`
                  }
                  icon={free ? 'checkmark-circle-outline' : 'lock-closed'}
                  fullWidth
                  loading={booking}
                  disabled={booking || maxQuantity === 0}
                  onPress={() => void startBooking()}
                />
                <AppText style={styles.fine}>
                  {free
                    ? 'Free registration — no payment is taken.'
                    : 'Paid securely through Razorpay. Your QR ticket is issued only after the payment is verified.'}
                </AppText>
              </>
            ) : null}
          </View>

          <View style={styles.card}>
            <AppText style={styles.cardEyebrow}>AT THE DOOR</AppText>
            <AppText style={styles.description}>
              Show the QR code on each ticket. Event staff scan it once — a used or forged code is
              refused.
            </AppText>
            <Button
              label="My tickets"
              icon="ticket-outline"
              variant="secondary"
              fullWidth
              onPress={() => router.push('/me/tickets')}
            />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  hero: { height: 460, justifyContent: 'flex-end' },
  coverFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
  heroTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  heroBody: { padding: spacing.lg, gap: 8 },
  kindPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(8,8,8,0.55)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  kindDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.accent },
  kindText: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  title: { color: colors.white },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  metaText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  body: { paddingHorizontal: spacing.lg, gap: 14, marginTop: -6 },
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: 10,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.4,
    color: colors.textMuted,
  },
  soldOut: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.2,
    color: colors.danger,
  },
  description: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  organiser: { fontFamily: fonts.medium, fontSize: 10.5, color: colors.textMuted },
  hint: { fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted },
  tier: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  tierActive: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
  tierDisabled: { opacity: 0.55 },
  tierCopy: { flex: 1, gap: 2 },
  tierNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tierName: { fontFamily: fonts.semibold, fontSize: 13, color: colors.text },
  tierDescription: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
    color: colors.textMuted,
  },
  tierMeta: { fontFamily: fonts.medium, fontSize: 9.5, color: colors.textMuted },
  tierPrice: { fontFamily: fonts.bold, fontSize: 13, color: colors.text },
  quantityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  quantityLabel: { fontFamily: fonts.semibold, fontSize: 12, color: colors.text },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepperButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceRaised,
  },
  stepperDisabled: { opacity: 0.4 },
  stepperValue: { fontFamily: fonts.bold, fontSize: 14, color: colors.text, minWidth: 18, textAlign: 'center' },
  error: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 16, color: colors.danger },
  fine: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 14,
    color: colors.textMuted,
  },
});
