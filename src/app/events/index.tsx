import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { EMPTY_COVER } from '@/lib/businessModel';
import { listUpcomingEvents } from '@/lib/eventApi';
import {
  eventKindLabel,
  formatEventDate,
  formatMoney,
  type EventSummary,
} from '@/lib/eventModel';
import { colors, fonts, radii, spacing } from '@/theme';

export default function EventsScreen() {
  const insets = useSafeAreaInsets();
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    if (mode === 'refresh') setRefreshing(true);
    try {
      setEvents(await listUpcomingEvents());
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load events');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
          <AppText variant="title">Events</AppText>
          <AppText style={styles.headerHint}>TICKETS ON RADIUS</AppText>
        </View>
        <IconButton
          icon="ticket-outline"
          size={40}
          variant="glass"
          accessibilityLabel="My tickets"
          onPress={() => router.push('/me/tickets')}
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
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 48 }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>WHAT&apos;S ON</AppText>
          <SerifText size={38} lineHeight={40}>
            Book the{'\n'}
            <SerifText size={38} italic color={colors.accent}>
              good nights.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Concerts, workshops, festivals and gatherings around you. Free registrations and paid
            tickets, with a QR code at the door.
          </AppText>
        </View>

        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.accent} />
            <AppText style={styles.loadingText}>Loading events…</AppText>
          </View>
        ) : null}

        {!loading && error ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Could not load events"
            message={error}
            actionLabel="Retry"
            onAction={() => void load('refresh')}
          />
        ) : null}

        {!loading && !error && events.length === 0 ? (
          <EmptyState
            icon="calendar-outline"
            title="No events on sale yet"
            message="When venues publish their next concert, workshop or gathering it will appear here."
            actionLabel="Explore restaurants"
            onAction={() => router.replace('/(tabs)')}
          />
        ) : null}

        {events.map((event) => (
          <ScalePressable
            key={event.id}
            scaleTo={0.99}
            accessibilityRole="button"
            accessibilityLabel={`${event.title} at ${event.venueName}`}
            onPress={() => router.push({ pathname: '/events/[id]', params: { id: event.id } })}
            style={styles.card}>
            <Image
              source={event.coverUrl ? { uri: event.coverUrl } : EMPTY_COVER}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={250}
            />
            <LinearGradient
              colors={['rgba(8,8,8,0.05)', 'rgba(6,4,5,0.72)', 'rgba(6,4,5,0.97)']}
              locations={[0, 0.5, 1]}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.cardTop}>
              <View style={styles.kindPill}>
                <View style={styles.kindDot} />
                <AppText style={styles.kindText}>{eventKindLabel(event.eventType).toUpperCase()}</AppText>
              </View>
              {event.ticketsRemaining === 0 ? (
                <View style={styles.soldOutPill}>
                  <AppText style={styles.soldOutText}>SOLD OUT</AppText>
                </View>
              ) : null}
            </View>
            <View style={styles.cardBody}>
              <AppText style={styles.cardDate}>{formatEventDate(event.startsAt, event.timezone)}</AppText>
              <SerifText size={28} lineHeight={30} style={styles.cardTitle} numberOfLines={2}>
                {event.title}
              </SerifText>
              <AppText style={styles.cardVenue} numberOfLines={1}>
                {event.venueName}
                {event.city ? ` · ${event.city}` : ''}
              </AppText>
              <View style={styles.cardFooter}>
                <AppText style={styles.cardPrice}>
                  {event.fromPrice > 0 ? `From ${formatMoney(event.fromPrice, event.currency)}` : 'Free entry'}
                </AppText>
                <View style={styles.cardCta}>
                  <AppText style={styles.cardCtaText}>Tickets</AppText>
                  <Ionicons name="arrow-forward" size={13} color={colors.accent} />
                </View>
              </View>
            </View>
          </ScalePressable>
        ))}

        <Button
          label="My tickets"
          icon="ticket-outline"
          variant="secondary"
          fullWidth
          onPress={() => router.push('/me/tickets')}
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
    fontSize: 6.5,
    letterSpacing: 0.9,
    color: colors.accent,
  },
  content: { paddingTop: 14, paddingHorizontal: spacing.lg, gap: 16 },
  hero: { gap: 8 },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.7,
    color: colors.accent,
  },
  lede: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
    maxWidth: 400,
  },
  loading: { alignItems: 'center', gap: 10, paddingVertical: 28 },
  loadingText: { fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted },
  card: {
    height: 300,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  coverFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  kindPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(8,8,8,0.62)',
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
  soldOutPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.dangerSoft,
  },
  soldOutText: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.1,
    color: colors.danger,
  },
  cardBody: { marginTop: 'auto', padding: spacing.lg, gap: 4 },
  cardDate: {
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  cardTitle: { color: colors.white },
  cardVenue: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textSecondary,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  cardPrice: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.text },
  cardCta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardCtaText: { fontFamily: fonts.bold, fontSize: 10.5, color: colors.accent },
});
