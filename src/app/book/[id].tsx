import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Rating } from '@/components/ui/Rating';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { getBusiness } from '@/data/businesses';
import { useApp } from '@/lib/AppContext';
import { costForTwoLabel, isBusinessId } from '@/lib/businessModel';
import {
  createReservation,
  fetchReservationAvailability,
  type CreatedReservation,
} from '@/lib/reservationApi';
import {
  availabilityMessage,
  newClientToken,
  nextReservationDays,
  statusLabel,
  type ReservationAvailability,
} from '@/lib/reservationModel';
import { usePublicBusiness } from '@/lib/usePublicBusiness';
import { useRequireAuth } from '@/lib/useRequireAuth';
import {
  bookingCode,
  formatBookingDate,
  formatLongDate,
  getNextDays,
} from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';
import type { Booking } from '@/types';

const TIMES = [
  '12:30 PM',
  '1:00 PM',
  '1:30 PM',
  '7:00 PM',
  '7:30 PM',
  '8:00 PM',
  '8:30 PM',
  '9:00 PM',
  '9:30 PM',
];

const OCCASIONS = ['Date night', 'Birthday', 'Anniversary', 'Friends', 'Family', 'Work'];

export default function BookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // A Supabase id books against live availability; bundled demo ids keep the sample flow.
  const live = isBusinessId(id);
  const { business: liveBusiness, loading: liveLoading, error: liveError } = usePublicBusiness(id);
  const demoBusiness = useMemo(() => (live ? undefined : getBusiness(id)), [id, live]);
  const business = live ? liveBusiness : demoBusiness;
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth();
  const { profile, addBooking, haptic } = useApp();
  const { showToast } = useToast();
  const days = useMemo(() => (live ? nextReservationDays(14) : getNextDays(14)), [live]);
  const [step, setStep] = useState(0);
  const [dayIndex, setDayIndex] = useState(0);
  const [time, setTime] = useState(live ? '' : '8:00 PM');
  const [guests, setGuests] = useState(2);
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [occasion, setOccasion] = useState('Date night');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [availabilityState, setAvailabilityState] = useState<{
    key: string;
    availability: ReservationAvailability | null;
    error: string | null;
  } | null>(null);
  const [availabilityRetry, setAvailabilityRetry] = useState(0);
  const [created, setCreated] = useState<CreatedReservation | null>(null);
  const clientToken = useRef<string | null>(null);

  const selectedDay = days[dayIndex];

  const requestKey = selectedDay ? `${selectedDay.iso}:${guests}` : '';
  const settled = availabilityState?.key === requestKey;
  const availability = settled ? availabilityState.availability : null;
  const availabilityError = settled ? availabilityState.error : null;
  const availabilityLoading = live && !settled;

  useEffect(() => {
    if (!live || !id || !selectedDay) return;
    let alive = true;
    const key = `${selectedDay.iso}:${guests}`;
    fetchReservationAvailability(id, selectedDay.iso, guests)
      .then((next) => {
        if (!alive) return;
        setAvailabilityState({ key, availability: next, error: null });
        const usable = next.slots.filter((slot) => slot.available);
        setTime((current) =>
          next.slots.some((slot) => slot.time === current && slot.available)
            ? current
            : (usable[0]?.time ?? ''),
        );
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setAvailabilityState({
          key,
          availability: null,
          error: error instanceof Error ? error.message : 'Could not load availability.',
        });
        setTime('');
      });
    return () => {
      alive = false;
    };
  }, [availabilityRetry, guests, id, live, selectedDay]);

  if (!ready) return null;

  if (live && liveLoading) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 80 }]}>
        <View style={styles.loadingBlock}>
          <Skeleton width={220} height={16} />
          <Skeleton width={160} height={12} />
        </View>
      </View>
    );
  }

  if (!business) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 80 }]}>
        <EmptyState
          icon="calendar-outline"
          title="Place not found"
          message={liveError ?? 'This listing is no longer available.'}
          actionLabel="Explore"
          onAction={() => router.replace('/')}
        />
      </View>
    );
  }

  const maxGuests = live ? Math.min(8, availability?.maxPartySize ?? 8) : 8;
  const selectedSlot = availability?.slots.find((slot) => slot.time === time);
  const timeLabel = live ? (selectedSlot?.label ?? '—') : time;
  const slotOptions = live
    ? (availability?.slots ?? []).map((slot) => ({
        key: slot.time,
        label: slot.label,
        available: slot.available,
      }))
    : TIMES.map((label, index) => ({
        key: label,
        label,
        available: (dayIndex * 3 + index) % 11 !== 0,
      }));
  const blockedReason = live ? availabilityMessage(availability?.reason ?? null) : null;
  const canContinue =
    (step !== 1 || (name.trim().length > 1 && phone.trim().length > 6)) &&
    (step !== 0 || !live || Boolean(time));

  const goBack = () => {
    if (step > 0) setStep((current) => current - 1);
    else router.back();
  };

  const next = () => {
    if (step === 1 && !canContinue) {
      showToast('Add a name and phone number to continue');
      return;
    }
    if (step === 2) {
      confirm();
      return;
    }
    haptic();
    setStep((current) => current + 1);
  };

  const confirm = () => {
    if (!canContinue) return;
    if (live) {
      if (!id || !selectedDay || !time) return;
      setSubmitting(true);
      // One token per attempt so a retry after a dropped connection reuses the
      // same idempotency key instead of creating a second reservation.
      clientToken.current = clientToken.current ?? newClientToken();
      createReservation({
        businessId: id,
        date: selectedDay.iso,
        time,
        partySize: guests,
        contactName: name.trim(),
        contactPhone: phone.trim(),
        occasion,
        specialRequests: notes,
        clientToken: clientToken.current,
      })
        .then((reservation) => {
          clientToken.current = null;
          setSubmitting(false);
          haptic('success');
          setCreated(reservation);
        })
        .catch((error: unknown) => {
          setSubmitting(false);
          showToast(error instanceof Error ? error.message : 'Could not request this table');
        });
      return;
    }
    setSubmitting(true);
    setTimeout(() => {
      const booking: Booking = {
        id: `booking-${Date.now()}`,
        businessId: business.id,
        businessName: business.name,
        date: selectedDay.iso,
        dateLabel: formatBookingDate(selectedDay.iso),
        time,
        guests,
        guestName: name.trim(),
        phone: phone.trim(),
        occasion,
        notes: notes.trim(),
        status: 'confirmed',
        code: bookingCode(),
        createdAt: new Date().toISOString(),
        demo: true,
      };
      addBooking(booking);
      haptic('success');
      setSubmitting(false);
      router.replace({ pathname: '/checkout/[id]', params: { id: booking.id } });
    }, 1200);
  };

  if (created) {
    const confirmed = created.status === 'confirmed';
    return (
      <View style={styles.root}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 40 },
          ]}>
          <View style={styles.stepHeading}>
            <AppText style={styles.eyebrow}>{confirmed ? 'TABLE CONFIRMED' : 'REQUEST SENT'}</AppText>
            <SerifText size={31} lineHeight={34}>
              {confirmed ? 'Your table is held.' : 'The restaurant has your request.'}
            </SerifText>
          </View>

          <View style={styles.summaryCard}>
            <View style={styles.summaryTop}>
              <View>
                <AppText style={styles.summaryEyebrow}>YOUR TABLE AT</AppText>
                <AppText style={styles.summaryVenue}>{business.name}</AppText>
              </View>
              <View style={styles.summaryBadge}>
                <AppText style={styles.summaryBadgeText}>{statusLabel(created.status)}</AppText>
              </View>
            </View>
            <View style={styles.summaryDivider} />
            <SummaryRow icon="calendar-outline" label="Date" value={formatLongDate(selectedDay.iso)} />
            <SummaryRow icon="time-outline" label="Time" value={timeLabel} />
            <SummaryRow
              icon="people-outline"
              label="Party"
              value={`${guests} ${guests === 1 ? 'guest' : 'guests'}`}
            />
            <SummaryRow icon="bookmark-outline" label="Reference" value={created.reference} />
          </View>

          <View style={styles.policyCard}>
            <AppText style={styles.policyTitle}>What happens next</AppText>
            <PolicyLine
              text={
                confirmed
                  ? 'The restaurant takes bookings instantly. Show this reference when you arrive.'
                  : 'The restaurant confirms or declines from its dashboard. The status updates in My bookings.'
              }
            />
            <PolicyLine text="No payment or deposit is taken by RADIUS. Order and pay at the restaurant." />
            <PolicyLine text="Changed your mind? Cancel from My bookings while it is still upcoming." />
          </View>

          <Button
            label="View my bookings"
            icon="calendar-outline"
            onPress={() => router.replace('/me/bookings')}
            style={styles.successButton}
          />
          <Button
            label="Back to Explore"
            variant="ghost"
            onPress={() => router.replace('/')}
            style={styles.successSecondary}
          />
        </ScrollView>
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
          variant="dark"
          accessibilityLabel={step > 0 ? 'Previous step' : 'Close booking'}
          onPress={goBack}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">Reserve a table</AppText>
          <AppText style={styles.headerStep}>STEP {step + 1} OF 3</AppText>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.progressRow}>
        {[0, 1, 2].map((index) => (
          <View
            key={index}
            style={[
              styles.progressSegment,
              index <= step && styles.progressSegmentActive,
            ]}
          />
        ))}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 132 + insets.bottom },
        ]}>
        <View style={styles.businessCard}>
          <Image source={business.cover} style={styles.businessImage} contentFit="cover" />
          <View style={styles.businessCopy}>
            <AppText style={styles.businessEyebrow}>{business.categoryLabel.toUpperCase()}</AppText>
            <AppText style={styles.businessName}>{business.name}</AppText>
            <AppText style={styles.businessMeta}>
              {business.neighborhood}, {business.city}
            </AppText>
            <View style={styles.businessRating}>
              {business.reviewCount > 0 ? (
                <Rating value={business.rating} count={business.reviewCount} size={10} />
              ) : (
                <AppText style={styles.businessNew}>NEW ON RADIUS</AppText>
              )}
              <View style={styles.metaDot} />
              <AppText style={styles.businessCost}>{costForTwoLabel(business)}</AppText>
            </View>
          </View>
          <View style={styles.demoPill}>
            <View style={styles.demoDot} />
            <AppText style={styles.demoPillText}>{live ? 'LIVE' : 'DEMO'}</AppText>
          </View>
        </View>

        {step === 0 ? (
          <>
            <View style={styles.stepHeading}>
              <AppText style={styles.eyebrow}>PICK A MOMENT</AppText>
              <SerifText size={31} lineHeight={34}>
                When should we{'\n'}hold your table?
              </SerifText>
            </View>

            <View style={styles.block}>
              <AppText style={styles.blockLabel}>Choose a date</AppText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.dateRow}>
                {days.map((day, index) => {
                  const active = index === dayIndex;
                  return (
                    <ScalePressable
                      key={day.iso}
                      onPress={() => {
                        setDayIndex(index);
                        haptic();
                      }}
                      scaleTo={0.95}
                      style={[styles.dateCard, active && styles.dateCardActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}>
                      <AppText style={[styles.dateWeekday, active && styles.dateTextActive]}>
                        {index === 0 ? 'TODAY' : day.weekday.toUpperCase()}
                      </AppText>
                      <AppText style={[styles.dateDay, active && styles.dateTextActive]}>{day.day}</AppText>
                      <AppText style={[styles.dateMonth, active && styles.dateTextActive]}>
                        {day.month.toUpperCase()}
                      </AppText>
                    </ScalePressable>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.block}>
              <View style={styles.blockLabelRow}>
                <AppText style={styles.blockLabel}>Party size</AppText>
                <AppText style={styles.blockHint}>Up to {maxGuests} guests</AppText>
              </View>
              <View style={styles.partyCard}>
                <IconButton
                  icon="remove"
                  size={38}
                  variant="dark"
                  iconSize={18}
                  accessibilityLabel="Fewer guests"
                  onPress={() => setGuests((current) => Math.max(1, current - 1))}
                />
                <View style={styles.partyCopy}>
                  <AppText style={styles.partyValue}>{guests}</AppText>
                  <AppText style={styles.partyLabel}>{guests === 1 ? 'guest' : 'guests'}</AppText>
                </View>
                <IconButton
                  icon="add"
                  size={38}
                  variant="accent"
                  iconSize={18}
                  accessibilityLabel="More guests"
                  onPress={() => setGuests((current) => Math.min(maxGuests, current + 1))}
                />
              </View>
            </View>

            <View style={styles.block}>
              <View style={styles.blockLabelRow}>
                <AppText style={styles.blockLabel}>Available times</AppText>
                <View style={styles.demoNoteInline}>
                  <Ionicons
                    name={live ? 'pulse-outline' : 'flask-outline'}
                    size={10}
                    color={colors.accent}
                  />
                  <AppText style={styles.demoNoteInlineText}>
                    {live ? 'LIVE AVAILABILITY' : 'SAMPLE SLOTS'}
                  </AppText>
                </View>
              </View>
              {live && availabilityLoading ? (
                <View style={styles.timeGrid}>
                  {[1, 2, 3, 4, 5, 6].map((item) => (
                    <Skeleton key={item} width={104} height={46} borderRadius={12} />
                  ))}
                </View>
              ) : live && availabilityError ? (
                <EmptyState
                  icon="cloud-offline-outline"
                  title="Could not load times"
                  message={availabilityError}
                  actionLabel="Try again"
                  onAction={() => setAvailabilityRetry((current) => current + 1)}
                />
              ) : blockedReason ? (
                <View style={styles.blockedCard}>
                  <Ionicons name="information-circle-outline" size={15} color={colors.textMuted} />
                  <AppText style={styles.blockedText}>{blockedReason}</AppText>
                </View>
              ) : slotOptions.length === 0 ? (
                <View style={styles.blockedCard}>
                  <Ionicons name="calendar-outline" size={15} color={colors.textMuted} />
                  <AppText style={styles.blockedText}>
                    No tables are published for this date. Try another day or party size.
                  </AppText>
                </View>
              ) : (
                <View style={styles.timeGrid}>
                  {slotOptions.map((slot) => {
                    const disabled = !slot.available;
                    const active = time === slot.key;
                    return (
                      <Pressable
                        key={slot.key}
                        disabled={disabled}
                        onPress={() => {
                          setTime(slot.key);
                          haptic();
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ disabled, selected: active }}
                        style={[
                          styles.timeSlot,
                          active && styles.timeSlotActive,
                          disabled && styles.timeSlotDisabled,
                        ]}>
                        <AppText
                          style={[
                            styles.timeText,
                            active && styles.timeTextActive,
                            disabled && styles.timeTextDisabled,
                          ]}>
                          {slot.label}
                        </AppText>
                        {disabled ? <AppText style={styles.soldOut}>FULL</AppText> : null}
                      </Pressable>
                    );
                  })}
                </View>
              )}
              <AppText style={styles.slotHint}>
                {live
                  ? (availability?.cancellationPolicy ??
                    'Times come from the restaurant and refresh as tables are taken.')
                  : 'Availability is simulated for this demonstration and is not live inventory.'}
              </AppText>
            </View>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <View style={styles.stepHeading}>
              <AppText style={styles.eyebrow}>A FEW DETAILS</AppText>
              <SerifText size={31} lineHeight={34}>
                Who should we{'\n'}expect?
              </SerifText>
            </View>

            <View style={styles.block}>
              <FormField
                label="Full name"
                value={name}
                onChangeText={setName}
                placeholder="Your name"
                autoCapitalize="words"
              />
              <FormField
                label="Phone number"
                value={phone}
                onChangeText={setPhone}
                placeholder="+91 00000 00000"
                keyboardType="phone-pad"
                hint={
                  live
                    ? 'Shared with the restaurant so they can reach you about this table.'
                    : 'Used only for this demo reservation reminder.'
                }
              />
            </View>

            <View style={styles.block}>
              <AppText style={styles.blockLabel}>{"What's the occasion?"}</AppText>
              <View style={styles.wrapRow}>
                {OCCASIONS.map((item) => (
                  <Chip
                    key={item}
                    label={item}
                    size="sm"
                    active={occasion === item}
                    onPress={() => setOccasion(item)}
                  />
                ))}
              </View>
            </View>

            <View style={styles.block}>
              <FormField
                label="Anything the team should know?"
                value={notes}
                onChangeText={setNotes}
                placeholder="Allergies, a quiet table, a birthday surprise…"
                multiline
                hint={
                  live ? 'Optional. Shared with the restaurant.' : 'Optional. Stored locally for this demo.'
                }
              />
            </View>

            <View style={styles.privacyNote}>
              <Ionicons name="lock-closed-outline" size={14} color={colors.textMuted} />
              <AppText style={styles.privacyText}>
                {live
                  ? 'Your name, phone and notes are shared with this restaurant for this booking. RADIUS takes no payment and no deposit — order and pay at the venue.'
                  : 'Your reservation details stay on this device. This demonstration does not send SMS, email or payment details anywhere.'}
              </AppText>
            </View>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <View style={styles.stepHeading}>
              <AppText style={styles.eyebrow}>ONE LAST LOOK</AppText>
              <SerifText size={31} lineHeight={34}>
                Everything look{'\n'}right?
              </SerifText>
            </View>

            <View style={styles.summaryCard}>
              <View style={styles.summaryTop}>
                <View>
                  <AppText style={styles.summaryEyebrow}>YOUR TABLE AT</AppText>
                  <AppText style={styles.summaryVenue}>{business.name}</AppText>
                </View>
                <View style={styles.summaryBadge}>
                  <AppText style={styles.summaryBadgeText}>{live ? 'LIVE' : 'DEMO'}</AppText>
                </View>
              </View>
              <View style={styles.summaryDivider} />
              <SummaryRow icon="calendar-outline" label="Date" value={formatLongDate(selectedDay.iso)} />
              <SummaryRow icon="time-outline" label="Time" value={timeLabel} />
              <SummaryRow
                icon="people-outline"
                label="Party"
                value={`${guests} ${guests === 1 ? 'guest' : 'guests'}`}
              />
              <SummaryRow icon="sparkles-outline" label="Occasion" value={occasion || 'No occasion'} />
              <SummaryRow icon="person-outline" label="Guest" value={name || 'Not provided'} />
              <SummaryRow icon="call-outline" label="Phone" value={phone || 'Not provided'} />
              {notes.trim() ? (
                <SummaryRow icon="chatbubble-outline" label="Notes" value={notes.trim()} />
              ) : null}
            </View>

            {business.offers[0] ? (
              <View style={styles.offerCard}>
                <Ionicons name="pricetag" size={16} color={colors.accent} />
                <View style={styles.offerCopy}>
                  <AppText style={styles.offerTitle}>{business.offers[0].title}</AppText>
                  <AppText style={styles.offerDetail}>
                    Mention this RADIUS offer when you arrive. Offers are sample data.
                  </AppText>
                </View>
              </View>
            ) : null}

            <View style={styles.policyCard}>
              <AppText style={styles.policyTitle}>Good to know</AppText>
              {live ? (
                <>
                  <PolicyLine text="No payment and no deposit. Order and pay at the restaurant." />
                  <PolicyLine
                    text={
                      availability?.autoConfirm
                        ? 'This restaurant confirms tables instantly.'
                        : 'The restaurant confirms your request from its reservations dashboard.'
                    }
                  />
                  <PolicyLine text="You can cancel from My bookings while the table is still upcoming." />
                </>
              ) : (
                <>
                  <PolicyLine text="No payment is taken. This is a demonstration reservation." />
                  <PolicyLine text="The venue would normally confirm availability within a few minutes." />
                  <PolicyLine text="You can cancel from My bookings at any time." />
                </>
              )}
            </View>
          </>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        {step > 0 ? (
          <Button label="Back" variant="ghost" onPress={goBack} style={styles.footerBack} />
        ) : null}
        <Button
          label={
            step === 2
              ? live
                ? 'Request reservation'
                : 'Confirm demo reservation'
              : 'Continue'
          }
          icon={step === 2 ? 'checkmark' : 'arrow-forward'}
          loading={submitting}
          disabled={!canContinue}
          fullWidth={step === 0}
          onPress={next}
          style={styles.footerNext}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function SummaryRow({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.summaryRow}>
      <View style={styles.summaryIcon}>
        <Ionicons name={icon} size={14} color={colors.textSecondary} />
      </View>
      <AppText style={styles.summaryLabel}>{label}</AppText>
      <AppText style={styles.summaryValue} numberOfLines={2}>
        {value}
      </AppText>
    </View>
  );
}

function PolicyLine({ text }: { text: string }) {
  return (
    <View style={styles.policyLine}>
      <Ionicons name="checkmark-circle-outline" size={13} color={colors.accent} />
      <AppText style={styles.policyText}>{text}</AppText>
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
  headerStep: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  headerSpacer: {
    width: 40,
  },
  progressRow: {
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: spacing.lg,
    paddingBottom: 10,
  },
  progressSegment: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.surfaceRaised,
  },
  progressSegmentActive: {
    backgroundColor: colors.accent,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: 8,
  },
  loadingBlock: {
    paddingHorizontal: spacing.lg,
    gap: 10,
  },
  blockedCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  blockedText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  successButton: {
    marginTop: 18,
  },
  successSecondary: {
    marginTop: 8,
  },
  businessCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  businessImage: {
    width: 68,
    height: 78,
    borderRadius: radii.md,
  },
  businessCopy: {
    flex: 1,
    gap: 2,
  },
  businessEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1,
    color: colors.accent,
  },
  businessName: {
    fontFamily: fonts.display,
    fontSize: 16,
    lineHeight: 19,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    color: colors.text,
  },
  businessMeta: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  businessNew: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  businessRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  businessCost: {
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textSecondary,
  },
  metaDot: {
    width: 2.5,
    height: 2.5,
    borderRadius: 1.5,
    backgroundColor: colors.textMuted,
  },
  demoPill: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 3,
    backgroundColor: colors.surfaceRaised,
  },
  demoDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  demoPillText: {
    fontFamily: fonts.bold,
    fontSize: 6,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  stepHeading: {
    marginTop: 26,
    gap: 6,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.5,
    color: colors.accent,
  },
  block: {
    marginTop: 24,
    gap: 11,
  },
  blockLabel: {
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  blockLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  blockHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.textMuted,
  },
  dateRow: {
    gap: 8,
  },
  dateCard: {
    width: 64,
    height: 82,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dateCardActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  dateWeekday: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.7,
    color: colors.textMuted,
  },
  dateDay: {
    fontFamily: fonts.displayBold,
    fontSize: 22,
    color: colors.text,
    lineHeight: 24,
  },
  dateMonth: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.6,
    color: colors.textMuted,
  },
  dateTextActive: {
    color: colors.white,
  },
  partyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  partyCopy: {
    alignItems: 'center',
  },
  partyValue: {
    fontFamily: fonts.bold,
    fontSize: 24,
    lineHeight: 27,
    color: colors.text,
  },
  partyLabel: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  timeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  timeSlot: {
    width: '31.6%',
    height: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  timeSlotActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  timeSlotDisabled: {
    opacity: 0.44,
    backgroundColor: 'rgba(20,14,14,0.4)',
  },
  timeText: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  timeTextActive: {
    color: colors.white,
  },
  timeTextDisabled: {
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  soldOut: {
    fontFamily: fonts.bold,
    fontSize: 5.5,
    letterSpacing: 0.7,
    color: colors.textMuted,
  },
  slotHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
  },
  demoNoteInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  demoNoteInlineText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.7,
    color: colors.accent,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  privacyNote: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 22,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  privacyText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  summaryCard: {
    marginTop: 22,
    padding: 16,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.2)',
    backgroundColor: colors.surfaceSoft,
    gap: 11,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1,
    color: colors.textMuted,
  },
  summaryVenue: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
    marginTop: 2,
  },
  summaryBadge: {
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  summaryBadgeText: {
    fontFamily: fonts.extrabold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.white,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  summaryIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryLabel: {
    width: 66,
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  summaryValue: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.text,
    textAlign: 'right',
  },
  offerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    padding: 13,
    borderRadius: radii.lg,
    backgroundColor: colors.accentFaint,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.18)',
  },
  offerCopy: {
    flex: 1,
    gap: 2,
  },
  offerTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  offerDetail: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13,
    color: colors.textMuted,
  },
  policyCard: {
    marginTop: 16,
    padding: 15,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceSoft,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  policyTitle: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.text,
    marginBottom: 2,
  },
  policyLine: {
    flexDirection: 'row',
    gap: 7,
  },
  policyText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 9,
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    backgroundColor: 'rgba(10,8,8,0.97)',
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerBack: {
    flex: 1,
  },
  footerNext: {
    flex: 2,
  },
});
