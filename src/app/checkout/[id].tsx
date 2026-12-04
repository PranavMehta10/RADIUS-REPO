import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { useToast } from '@/components/ui/Toast';
import { getBusiness } from '@/data/businesses';
import { isBusinessId } from '@/lib/businessModel';
import { fetchPublicBusiness } from '@/lib/businessApi';
import type { Business } from '@/types';
import { useApp } from '@/lib/AppContext';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { formatCost, pluralize } from '@/lib/utils';
import { colors, fonts, gradients, radii, shadows, spacing } from '@/theme';
import type { BookingPayment, PaymentMethod } from '@/types';

type Phase = 'review' | 'processing' | 'success' | 'failed';

const DEPOSIT_PER_GUEST = 500;
const SERVICE_RATE = 0.05;
const OFFER_RATE = 0.1;

const METHODS: {
  key: PaymentMethod;
  label: string;
  detail: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    key: 'upi',
    label: 'UPI',
    detail: 'Pay by any UPI app',
    icon: 'phone-portrait-outline',
  },
  {
    key: 'card',
    label: 'Card',
    detail: 'Credit or debit card',
    icon: 'card-outline',
  },
  {
    key: 'netbanking',
    label: 'Net banking',
    detail: 'All major banks',
    icon: 'business-outline',
  },
  {
    key: 'wallet',
    label: 'Wallet',
    detail: 'RADIUS demo wallet',
    icon: 'wallet-outline',
  },
];

export default function CheckoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth();
  const { bookings, profile, updateBooking, haptic } = useApp();
  const { showToast } = useToast();

  const booking = bookings.find((item) => item.id === id);
  // Sample bookings point at bundled ids; only live ids are looked up remotely.
  const liveBusinessId =
    booking && isBusinessId(booking.businessId) ? booking.businessId : null;
  const [business, setBusiness] = useState<Business | null>(() =>
    booking && !liveBusinessId ? (getBusiness(booking.businessId) ?? null) : null,
  );

  useEffect(() => {
    if (!liveBusinessId) return;
    fetchPublicBusiness(liveBusinessId)
      .then((result) => setBusiness(result.business))
      .catch(() => setBusiness(null));
  }, [liveBusinessId]);

  const [phase, setPhase] = useState<Phase>('review');
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [name, setName] = useState(booking?.guestName ?? profile.name);
  const [phone, setPhone] = useState(booking?.phone ?? profile.phone);
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [expiry, setExpiry] = useState('09/29');
  const [cvv, setCvv] = useState('123');
  const [simulateDecline, setSimulateDecline] = useState(false);
  const [reference, setReference] = useState('');

  const totals = useMemo(() => {
    const guests = booking?.guests ?? 2;
    const deposit = DEPOSIT_PER_GUEST * guests;
    const service = Math.round(deposit * SERVICE_RATE);
    const offer = business?.offers.length ? Math.round(deposit * OFFER_RATE) : 0;
    const estimate = business ? Math.round((business.costForTwo / 2) * guests) : 0;
    return {
      guests,
      estimate,
      deposit,
      service,
      offer,
      payable: deposit + service - offer,
    };
  }, [booking?.guests, business]);

  if (!ready) return null;

  if (!booking) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 80 }]}>
        <EmptyState
          icon="receipt-outline"
          title="Reservation not found"
          message="This booking is no longer on your device."
          actionLabel="Back to bookings"
          onAction={() => router.replace('/me/bookings')}
        />
      </View>
    );
  }

  const pay = () => {
    if (!name.trim() || phone.trim().length < 6) {
      showToast('Check the guest details before paying');
      return;
    }
    if (method === 'card' && cardNumber.replace(/\s/g, '').length < 12) {
      showToast('Enter a valid demo card number');
      return;
    }
    setPhase('processing');
    haptic('medium');

    setTimeout(() => {
      if (simulateDecline) {
        setPhase('failed');
        haptic('medium');
        showToast('Payment declined in this demonstration');
        return;
      }
      const ref = `PAY-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const payment: BookingPayment = {
        method,
        amount: totals.payable,
        reference: ref,
        status: 'paid',
        paidAt: new Date().toISOString(),
      };
      updateBooking(booking.id, { payment, guestName: name.trim(), phone: phone.trim() });
      setReference(ref);
      setPhase('success');
      haptic('success');
    }, 1800);
  };

  if (phase === 'processing') {
    return (
      <View style={[styles.root, styles.centered, { paddingTop: insets.top }]}>
        <View style={styles.processingRing}>
          <LinearGradient
            colors={gradients.primary}
            start={{ x: 0.2, y: 0.1 }}
            end={{ x: 0.9, y: 0.9 }}
            style={styles.processingGradient}>
            <ActivityIndicator size="large" color={colors.white} />
          </LinearGradient>
        </View>
        <SerifText size={30} lineHeight={34} align="center" style={styles.processingTitle}>
          Processing your{'\n'}payment.
        </SerifText>
        <AppText style={styles.processingText} align="center">
          Do not close this screen. This is a simulated gateway — no money moves.
        </AppText>
      </View>
    );
  }

  if (phase === 'success') {
    return (
      <View style={styles.root}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + 26, paddingBottom: insets.bottom + 34 },
          ]}>
          <View style={styles.successBlock}>
            <View style={styles.successRing}>
              <LinearGradient
                colors={gradients.amber}
                start={{ x: 0.2, y: 0.1 }}
                end={{ x: 0.9, y: 0.9 }}
                style={styles.processingGradient}>
                <Ionicons name="checkmark" size={38} color={colors.ink} />
              </LinearGradient>
            </View>
            <View style={styles.demoRow}>
              <View style={styles.demoDot} />
              <AppText style={styles.demoText}>DEMO PAYMENT CAPTURED</AppText>
            </View>
            <SerifText size={34} lineHeight={38} align="center" style={styles.successTitle}>
              Your table is{'\n'}
              <SerifText size={34} italic color={colors.amber}>
                confirmed.
              </SerifText>
            </SerifText>
            <AppText style={styles.successText} align="center">
              The reservation deposit for {booking.businessName} is recorded on this device. No payment
              provider was contacted and no money moved.
            </AppText>
          </View>

          <View style={styles.receipt}>
            <View style={styles.receiptTop}>
              <View>
                <AppText style={styles.receiptEyebrow}>PAYMENT RECEIPT</AppText>
                <AppText style={styles.receiptAmount}>{formatCost(totals.payable)}</AppText>
              </View>
              <View style={styles.referencePill}>
                <AppText style={styles.referenceText}>{reference}</AppText>
              </View>
            </View>
            <View style={styles.receiptDivider} />
            <ReceiptRow label="Reservation" value={booking.code} />
            <ReceiptRow label="Method" value={METHODS.find((m) => m.key === method)?.label ?? 'UPI'} />
            <ReceiptRow label="Guests" value={`${booking.guests}`} />
            <ReceiptRow label="Table" value={`${booking.dateLabel} · ${booking.time}`} />
            <ReceiptRow label="Status" value="Captured" accent />
          </View>

          <View style={styles.ticketLink} onStartShouldSetResponder={() => true}>
            <View style={styles.ticketIcon}>
              <Ionicons name="ticket-outline" size={17} color={colors.amber} />
            </View>
            <View style={styles.ticketCopy}>
              <AppText style={styles.ticketTitle}>Digital ticket</AppText>
              <AppText style={styles.ticketText}>
                Open the reservation ticket with the venue code {booking.code}.
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open digital ticket"
              onPress={() => router.replace({ pathname: '/booking-confirmed', params: { id: booking.id } })}
              style={styles.ticketButton}>
              <Ionicons name="arrow-forward" size={16} color={colors.ink} />
            </Pressable>
          </View>

          <View style={styles.successActions}>
            <Button
              label="View my bookings"
              icon="calendar-outline"
              fullWidth
              onPress={() => router.replace('/me/bookings')}
            />
            <Button
              label="Back to Explore"
              variant="ghost"
              fullWidth
              onPress={() => router.replace('/')}
            />
          </View>
        </ScrollView>
      </View>
    );
  }

  if (phase === 'failed') {
    return (
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
          <IconButton
            icon="close"
            size={40}
            variant="glass"
            accessibilityLabel="Close checkout"
            onPress={() => router.replace('/me/bookings')}
          />
          <View style={styles.headerCopy}>
            <AppText variant="title">Payment failed</AppText>
            <AppText style={styles.headerHint}>NO CHARGE WAS MADE</AppText>
          </View>
          <View style={styles.headerSpacer} />
        </View>

        <View style={[styles.content, styles.centered, { paddingBottom: insets.bottom + 34 }]}>
          <View style={styles.failRing}>
            <Ionicons name="close" size={34} color={colors.danger} />
          </View>
          <SerifText size={32} lineHeight={36} align="center" style={styles.failTitle}>
            We couldn’t{'\n'}take the payment.
          </SerifText>
          <AppText style={styles.failText} align="center">
            The bank declined the transaction, so nothing was captured. Your table is still held for a
            short while — try another method to confirm it.
          </AppText>

          <View style={styles.failCard}>
            <ReceiptRow label="Reservation" value={booking.code} />
            <ReceiptRow label="Amount" value={formatCost(totals.payable)} />
            <ReceiptRow label="Reason" value="Declined by issuer" />
          </View>

          <Button
            label="Try another method"
            icon="refresh-outline"
            fullWidth
            onPress={() => setPhase('review')}
            style={styles.failButton}
          />
          <Button
            label="Back to bookings"
            variant="ghost"
            fullWidth
            onPress={() => router.replace('/me/bookings')}
          />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton
          icon="arrow-back"
          size={40}
          variant="glass"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">Checkout</AppText>
          <AppText style={styles.headerHint}>SECURE · DEMO</AppText>
        </View>
        <IconButton
          icon="help-circle-outline"
          size={40}
          variant="glass"
          accessibilityLabel="Checkout help"
          onPress={() => showToast('This checkout is a demonstration — no gateway is connected')}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 132 + insets.bottom },
        ]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>CONFIRM YOUR TABLE</AppText>
          <SerifText size={32} lineHeight={35}>
            One last{'\n'}
            <SerifText size={32} italic color={colors.accent}>
              detail.
            </SerifText>
          </SerifText>
        </View>

        <View style={styles.summaryCard}>
          {business ? (
            <Image source={business.cover} style={styles.summaryImage} contentFit="cover" />
          ) : null}
          <View style={styles.summaryCopy}>
            <AppText style={styles.summaryName}>{booking.businessName}</AppText>
            <AppText style={styles.summaryMeta}>
              {booking.dateLabel} · {booking.time}
            </AppText>
            <AppText style={styles.summaryMeta}>
              {pluralize(booking.guests, 'guest')}
              {booking.occasion ? ` · ${booking.occasion}` : ''}
            </AppText>
            <View style={styles.codeRow}>
              <View style={styles.codePill}>
                <AppText style={styles.codeText}>{booking.code}</AppText>
              </View>
              <AppText style={styles.codeLabel}>RESERVATION CODE</AppText>
            </View>
          </View>
        </View>

        <View style={styles.block}>
          <AppText style={styles.blockLabel}>PRICE BREAKDOWN</AppText>
          <View style={styles.card}>
            <ReceiptRow
              label={`Estimated table total (${pluralize(totals.guests, 'guest')})`}
              value={formatCost(totals.estimate)}
              hint="Informational only — menu prices are billed at the venue."
            />
            <ReceiptRow label="Reservation deposit" value={formatCost(totals.deposit)} />
            <ReceiptRow label="Service charge (5%)" value={formatCost(totals.service)} />
            {totals.offer > 0 ? (
              <ReceiptRow
                label="RADIUS offer (demo)"
                value={`−${formatCost(totals.offer)}`}
                accent
              />
            ) : null}
            <View style={styles.divider} />
            <ReceiptRow label="Payable now" value={formatCost(totals.payable)} total />
          </View>
        </View>

        <View style={styles.block}>
          <AppText style={styles.blockLabel}>GUEST DETAILS</AppText>
          <View style={styles.card}>
            <FormField
              label="Name"
              value={name}
              onChangeText={setName}
              placeholder="Guest name"
            />
            <FormField
              label="Phone"
              value={phone}
              onChangeText={setPhone}
              placeholder="+91 00000 00000"
              keyboardType="phone-pad"
              hint="Used for the demo reservation reminder only."
            />
          </View>
        </View>

        <View style={styles.block}>
          <AppText style={styles.blockLabel}>PAYMENT METHOD</AppText>
          <View style={styles.methods}>
            {METHODS.map((option) => {
              const selected = method === option.key;
              return (
                <ScalePressable
                  key={option.key}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={option.label}
                  onPress={() => setMethod(option.key)}
                  scaleTo={0.98}
                  style={[styles.method, selected && styles.methodActive]}>
                  <View style={[styles.methodIcon, selected && styles.methodIconActive]}>
                    <Ionicons
                      name={option.icon}
                      size={16}
                      color={selected ? colors.ink : colors.textSecondary}
                    />
                  </View>
                  <View style={styles.methodCopy}>
                    <AppText style={[styles.methodLabel, selected && { color: colors.text }]}>
                      {option.label}
                    </AppText>
                    <AppText style={styles.methodDetail}>{option.detail}</AppText>
                  </View>
                  <View style={[styles.radio, selected && styles.radioActive]}>
                    {selected ? <View style={styles.radioDot} /> : null}
                  </View>
                </ScalePressable>
              );
            })}
          </View>

          {method === 'card' ? (
            <View style={styles.card}>
              <FormField
                label="Card number"
                value={cardNumber}
                onChangeText={setCardNumber}
                placeholder="4242 4242 4242 4242"
                keyboardType="number-pad"
              />
              <View style={styles.row}>
                <View style={styles.rowItem}>
                  <FormField
                    label="Expiry"
                    value={expiry}
                    onChangeText={setExpiry}
                    placeholder="MM/YY"
                  />
                </View>
                <View style={styles.rowItem}>
                  <FormField
                    label="CVV"
                    value={cvv}
                    onChangeText={setCvv}
                    placeholder="123"
                    secureTextEntry
                  />
                </View>
              </View>
              <AppText style={styles.cardHint}>
                Demonstration values are pre-filled. No card details are stored or sent anywhere.
              </AppText>
            </View>
          ) : null}
        </View>

        <View style={styles.demoToggle}>
          <View style={styles.demoToggleCopy}>
            <AppText style={styles.demoToggleTitle}>Simulate a declined payment</AppText>
            <AppText style={styles.demoToggleText}>
              Turns on the failure state so you can see how a blocked payment is handled.
            </AppText>
          </View>
          <Switch
            value={simulateDecline}
            onValueChange={setSimulateDecline}
            trackColor={{ false: colors.surfaceRaised, true: colors.accent }}
            thumbColor={colors.white}
            accessibilityLabel="Simulate a declined payment"
          />
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoNoteText}>
            This checkout is a demonstration. No payment gateway, bank or card network is connected and
            no money is taken.
          </AppText>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <View style={styles.footerTotal}>
          <AppText style={styles.footerTotalLabel}>Payable now</AppText>
          <AppText style={styles.footerTotalValue}>{formatCost(totals.payable)}</AppText>
        </View>
        <Button
          label={`Pay ${formatCost(totals.payable)}`}
          icon="lock-closed"
          fullWidth
          onPress={pay}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function ReceiptRow({
  label,
  value,
  hint,
  accent,
  total,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: boolean;
  total?: boolean;
}) {
  return (
    <View style={styles.receiptRow}>
      <View style={styles.receiptLabelWrap}>
        <AppText style={[styles.receiptLabel, total && styles.receiptLabelTotal]}>
          {label}
        </AppText>
        {hint ? <AppText style={styles.receiptHint}>{hint}</AppText> : null}
      </View>
      <AppText
        style={[
          styles.receiptValue,
          accent && { color: colors.amber },
          total && styles.receiptValueTotal,
        ]}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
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
    color: colors.accentHot,
  },
  headerSpacer: {
    width: 40,
  },
  content: {
    paddingTop: 12,
  },
  hero: {
    paddingHorizontal: spacing.lg,
    gap: 8,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.6,
    color: colors.accentHot,
  },
  summaryCard: {
    flexDirection: 'row',
    gap: 12,
    marginHorizontal: spacing.lg,
    marginTop: 18,
    padding: 12,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  summaryImage: {
    width: 84,
    height: 96,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceRaised,
  },
  summaryCopy: {
    flex: 1,
    gap: 2,
    justifyContent: 'center',
  },
  summaryName: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  summaryMeta: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 7,
  },
  codePill: {
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  codeText: {
    fontFamily: fonts.extrabold,
    fontSize: 9,
    letterSpacing: 0.6,
    color: colors.white,
  },
  codeLabel: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  block: {
    marginTop: 24,
    gap: 9,
  },
  blockLabel: {
    marginHorizontal: spacing.lg,
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.4,
    color: colors.textMuted,
  },
  card: {
    marginHorizontal: spacing.lg,
    gap: 12,
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  receiptLabelWrap: {
    flex: 1,
    gap: 2,
  },
  receiptLabel: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textSecondary,
  },
  receiptLabelTotal: {
    fontFamily: fonts.bold,
    fontSize: 12.5,
    color: colors.text,
  },
  receiptHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13,
    color: colors.textMuted,
  },
  receiptValue: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  receiptValueTotal: {
    fontFamily: fonts.extrabold,
    fontSize: 15,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 3,
  },
  methods: {
    marginHorizontal: spacing.lg,
    gap: 8,
  },
  method: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  methodActive: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentFaint,
  },
  methodIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  methodIconActive: {
    backgroundColor: colors.accentHot,
  },
  methodCopy: {
    flex: 1,
    gap: 1,
  },
  methodLabel: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.textSecondary,
  },
  methodDetail: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: {
    borderColor: colors.accentHot,
  },
  radioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accentHot,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  rowItem: {
    flex: 1,
  },
  cardHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  demoToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: spacing.lg,
    marginTop: 22,
    padding: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  demoToggleCopy: {
    flex: 1,
    gap: 2,
  },
  demoToggleTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  demoToggleText: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13,
    color: colors.textMuted,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 22,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  demoNoteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: 10,
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    backgroundColor: 'rgba(10,8,8,0.97)',
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerTotal: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  footerTotalLabel: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textSecondary,
  },
  footerTotalValue: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    color: colors.text,
  },
  processingRing: {
    width: 96,
    height: 96,
    borderRadius: 48,
    overflow: 'hidden',
    marginBottom: 26,
    ...shadows.accent,
  },
  processingGradient: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  processingTitle: {
    color: colors.text,
  },
  processingText: {
    marginTop: 12,
    maxWidth: 300,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  successBlock: {
    alignItems: 'center',
    gap: 12,
  },
  successRing: {
    width: 86,
    height: 86,
    borderRadius: 43,
    overflow: 'hidden',
    marginBottom: 4,
    ...shadows.amber,
  },
  demoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,184,74,0.24)',
    backgroundColor: colors.amberSoft,
  },
  demoDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.amber,
  },
  demoText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1.1,
    color: colors.amber,
  },
  successTitle: {
    color: colors.text,
  },
  successText: {
    maxWidth: 340,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  receipt: {
    marginTop: 24,
    marginHorizontal: spacing.lg,
    padding: 15,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 9,
  },
  receiptTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  receiptEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 1.1,
    color: colors.textMuted,
  },
  receiptAmount: {
    marginTop: 3,
    fontFamily: fonts.extrabold,
    fontSize: 26,
    letterSpacing: -0.8,
    color: colors.text,
  },
  referencePill: {
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentFaint,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  referenceText: {
    fontFamily: fonts.extrabold,
    fontSize: 9,
    letterSpacing: 0.6,
    color: colors.accentHot,
  },
  receiptDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 3,
  },
  ticketLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginHorizontal: spacing.lg,
    marginTop: 12,
    padding: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,184,74,0.2)',
    backgroundColor: colors.amberSoft,
  },
  ticketIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  ticketCopy: {
    flex: 1,
    gap: 2,
  },
  ticketTitle: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  ticketText: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 13.5,
    color: colors.textSecondary,
  },
  ticketButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.amber,
  },
  successActions: {
    gap: 9,
    marginHorizontal: spacing.lg,
    marginTop: 22,
  },
  failRing: {
    width: 82,
    height: 82,
    borderRadius: 41,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(255,107,107,0.28)',
    marginBottom: 20,
  },
  failTitle: {
    color: colors.text,
  },
  failText: {
    marginTop: 12,
    maxWidth: 340,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  failCard: {
    alignSelf: 'stretch',
    gap: 9,
    marginTop: 24,
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  failButton: {
    marginTop: 22,
    alignSelf: 'stretch',
  },
});
