import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { getBusiness } from '@/data/businesses';
import { useApp } from '@/lib/AppContext';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { formatLongDate } from '@/lib/utils';
import { colors, fonts, gradients, radii, shadows, spacing } from '@/theme';

export default function BookingConfirmedScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth('/');
  const { bookings, profile } = useApp();
  const { showToast } = useToast();
  const booking = bookings.find((item) => item.id === id);
  const business = booking ? getBusiness(booking.businessId) : undefined;
  const [scale] = useState(() => new Animated.Value(0.7));
  const [fade] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        damping: 12,
        stiffness: 140,
        useNativeDriver: Platform.OS !== 'web',
      }),
      Animated.timing(fade, {
        toValue: 1,
        duration: 500,
        useNativeDriver: Platform.OS !== 'web',
      }),
    ]).start();
  }, [fade, scale]);

  if (!ready) return null;

  if (!booking) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 90, paddingHorizontal: spacing.lg }]}>
        <SerifText size={38}>Reservation not found.</SerifText>
        <AppText style={styles.missingText}>Return to Explore to make a new plan.</AppText>
        <Button label="Back to Explore" onPress={() => router.replace('/')} style={{ marginTop: 20 }} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={['rgba(208,0,50,0.14)', 'rgba(8,8,8,0)']}
        style={styles.topGlow}
        pointerEvents="none"
      />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 28, paddingBottom: insets.bottom + 30 },
        ]}>
        <Animated.View style={[styles.celebration, { opacity: fade, transform: [{ scale }] }]}>
          <View style={styles.ringOuter}>
            <View style={styles.ringInner}>
              <LinearGradient
                colors={gradients.amber}
                start={{ x: 0.2, y: 0.1 }}
                end={{ x: 0.9, y: 0.9 }}
                style={styles.ringGradient}>
                <Ionicons name="checkmark" size={40} color={colors.ink} />
              </LinearGradient>
            </View>
          </View>
          <View style={styles.sparkOne} />
          <View style={styles.sparkTwo} />
          <View style={styles.sparkThree} />
        </Animated.View>

        <View style={styles.demoRow}>
          <View style={styles.demoDot} />
          <AppText style={styles.demoText}>DEMO RESERVATION CONFIRMED</AppText>
        </View>

        <SerifText size={42} lineHeight={44} align="center" style={styles.title}>
          Your table is{'\n'}
          <SerifText size={42} italic color={colors.amber}>
            held.
          </SerifText>
        </SerifText>
        <AppText style={styles.subtitle}>
          {booking.businessName} has your request for {booking.guests}{' '}
          {booking.guests === 1 ? 'guest' : 'guests'} on {formatLongDate(booking.date)} at{' '}
          {booking.time}. In this demo, the reservation is stored on your device — no venue has been
          contacted.
        </AppText>

        <View style={styles.ticket}>
          {business ? (
            <Image source={business.cover} style={styles.ticketImage} contentFit="cover" />
          ) : null}
          <View style={styles.ticketBody}>
            <View style={styles.ticketTop}>
              <View>
                <AppText style={styles.ticketEyebrow}>YOUR TABLE</AppText>
                <AppText style={styles.ticketName}>{booking.businessName}</AppText>
              </View>
              <View style={styles.codePill}>
                <AppText style={styles.codeText}>{booking.code}</AppText>
              </View>
            </View>
            <View style={styles.ticketDivider} />
            <View style={styles.ticketGrid}>
              <TicketCell label="DATE" value={booking.dateLabel} />
              <TicketCell label="TIME" value={booking.time} />
              <TicketCell label="GUESTS" value={`${booking.guests}`} />
              <TicketCell label="NAME" value={profile.name.split(' ')[0]} />
            </View>
            {booking.occasion ? (
              <View style={styles.occasionPill}>
                <Ionicons name="sparkles" size={10} color={colors.amber} />
                <AppText style={styles.occasionText}>{booking.occasion}</AppText>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.nextCard}>
          <View style={styles.nextIcon}>
            <Ionicons name="notifications-outline" size={17} color={colors.textSecondary} />
          </View>
          <View style={styles.nextCopy}>
            <AppText style={styles.nextTitle}>What happens next</AppText>
            <AppText style={styles.nextText}>
              In a real experience, the venue would confirm and send a reminder. Here, you can manage
              or cancel this sample booking from your profile.
            </AppText>
          </View>
        </View>

        <View style={styles.actions}>
          <Button
            label="View my bookings"
            icon="calendar-outline"
            fullWidth
            onPress={() => router.replace('/me/bookings')}
          />
          <Button
            label="Back to exploring"
            variant="ghost"
            fullWidth
            onPress={() => router.replace('/')}
          />
          <Button
            label="Share details"
            variant="ghost"
            icon="share-outline"
            iconPosition="left"
            fullWidth
            onPress={() => showToast('Sharing is simulated in this demo')}
          />
        </View>

        <AppText style={styles.footnote}>
          RADIUS demonstration · sample availability · no payment taken
        </AppText>
      </ScrollView>
    </View>
  );
}

function TicketCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.ticketCell}>
      <AppText style={styles.cellLabel}>{label}</AppText>
      <AppText style={styles.cellValue}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 420,
  },
  content: {
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
  },
  celebration: {
    width: 118,
    height: 118,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  ringOuter: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 1,
    borderColor: 'rgba(255,184,74,0.32)',
    backgroundColor: 'rgba(255,184,74,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringInner: {
    width: 70,
    height: 70,
    borderRadius: 35,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.amber,
  },
  ringGradient: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sparkOne: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.amber,
  },
  sparkTwo: {
    position: 'absolute',
    bottom: 14,
    left: 0,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.amber,
    opacity: 0.7,
  },
  sparkThree: {
    position: 'absolute',
    top: 30,
    left: 2,
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.text,
    opacity: 0.45,
  },
  demoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.24)',
    backgroundColor: colors.accentFaint,
    marginBottom: 14,
  },
  demoDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  demoText: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  title: {
    color: colors.text,
  },
  subtitle: {
    marginTop: 12,
    maxWidth: 370,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  ticket: {
    width: '100%',
    marginTop: 26,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    ...shadows.card,
  },
  ticketImage: {
    width: '100%',
    height: 112,
  },
  ticketBody: {
    padding: 16,
  },
  ticketTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  ticketEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 1,
    color: colors.textMuted,
  },
  ticketName: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
    marginTop: 2,
  },
  codePill: {
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  codeText: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  ticketDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 14,
  },
  ticketGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  ticketCell: {
    gap: 3,
  },
  cellLabel: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.9,
    color: colors.textMuted,
  },
  cellValue: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  occasionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    marginTop: 14,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.accentSoft,
  },
  occasionText: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    color: colors.accent,
  },
  nextCard: {
    width: '100%',
    flexDirection: 'row',
    gap: 11,
    marginTop: 14,
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  nextIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextCopy: {
    flex: 1,
    gap: 3,
  },
  nextTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  nextText: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.textMuted,
  },
  actions: {
    width: '100%',
    gap: 8,
    marginTop: 24,
  },
  footnote: {
    marginTop: 20,
    fontFamily: fonts.medium,
    fontSize: 8,
    letterSpacing: 0.4,
    color: colors.textMuted,
    textAlign: 'center',
  },
  missingText: {
    marginTop: 10,
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.textSecondary,
  },
});
