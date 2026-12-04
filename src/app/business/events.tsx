import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { listManagedEvents } from '@/lib/eventApi';
import {
  eventKindLabel,
  eventStatusLabel,
  formatEventDate,
  formatMoney,
  type EventSummary,
} from '@/lib/eventModel';
import { useMyBusinesses } from '@/lib/useBusinesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';

export default function BusinessEventsScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth('/business/events');
  const { id: routeId } = useLocalSearchParams<{ id?: string }>();
  const { businesses } = useMyBusinesses();
  const business = businesses.find((venue) => venue.id === routeId) ?? businesses[0] ?? null;

  const [events, setEvents] = useState<EventSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (!business) return;
      if (mode === 'refresh') setRefreshing(true);
      try {
        setEvents(await listManagedEvents(business.id));
        setError(null);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load events');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [business],
  );

  useEffect(() => {
    if (!ready) return;
    void load();
  }, [ready, load]);

  if (!ready) return null;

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
          <AppText variant="title">Events</AppText>
          <AppText style={styles.headerHint}>ORGANISER TOOLS</AppText>
        </View>
        <IconButton
          icon="qr-code-outline"
          size={40}
          variant="dark"
          accessibilityLabel="Scan tickets"
          onPress={() =>
            router.push({
              pathname: '/business/scan',
              params: business ? { businessId: business.id } : {},
            })
          }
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
          <AppText style={styles.eyebrow}>{business ? business.name.toUpperCase() : 'YOUR VENUE'}</AppText>
          <SerifText size={32} lineHeight={34}>
            Put a night{'\n'}
            <SerifText size={32} italic color={colors.accent}>
              on sale.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Create the event, set free or paid ticket tiers, then scan QR codes at the door.
          </AppText>
        </View>

        {!business ? (
          <EmptyState
            icon="storefront-outline"
            title="No venue yet"
            message="Create your venue profile before publishing events."
            actionLabel="List your venue"
            onAction={() => router.push('/business/register')}
          />
        ) : null}

        {business ? (
          <Button
            label="Create an event"
            icon="add"
            fullWidth
            onPress={() =>
              router.push({
                pathname: '/business/event/[id]',
                params: { id: 'new', businessId: business.id },
              })
            }
          />
        ) : null}

        {loading && business ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.accent} />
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

        {!loading && !error && business && events.length === 0 ? (
          <EmptyState
            icon="calendar-outline"
            title="No events yet"
            message="Publish a concert, workshop or gathering. Free tickets need no payment gateway."
          />
        ) : null}

        {events.map((event) => (
          <ScalePressable
            key={event.id}
            scaleTo={0.99}
            onPress={() =>
              router.push({ pathname: '/business/event/[id]', params: { id: event.id } })
            }
            style={styles.card}>
            <View style={styles.cardTop}>
              <AppText style={styles.kind}>{eventKindLabel(event.eventType).toUpperCase()}</AppText>
              <View
                style={[
                  styles.pill,
                  event.status === 'published' && styles.pillLive,
                  event.status === 'cancelled' && styles.pillDanger,
                ]}>
                <AppText style={styles.pillText}>{eventStatusLabel(event.status).toUpperCase()}</AppText>
              </View>
            </View>
            <AppText style={styles.title} numberOfLines={2}>
              {event.title}
            </AppText>
            <AppText style={styles.meta}>{formatEventDate(event.startsAt, event.timezone)}</AppText>
            <View style={styles.footer}>
              <AppText style={styles.meta}>
                {event.ticketsRemaining} left ·{' '}
                {event.fromPrice > 0 ? `from ${formatMoney(event.fromPrice, event.currency)}` : 'Free'}
              </AppText>
              <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
            </View>
          </ScalePressable>
        ))}

        {business ? (
          <Button
            label="Scan tickets at the door"
            icon="qr-code-outline"
            variant="secondary"
            fullWidth
            onPress={() =>
              router.push({ pathname: '/business/scan', params: { businessId: business.id } })
            }
          />
        ) : null}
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
  headerHint: { fontFamily: fonts.bold, fontSize: 8, letterSpacing: 1.1, color: colors.accent },
  content: { paddingHorizontal: spacing.lg, paddingTop: 10, gap: 12 },
  hero: { gap: 6, marginBottom: 4 },
  eyebrow: { fontFamily: fonts.bold, fontSize: 9, letterSpacing: 1.6, color: colors.accent },
  lede: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
    maxWidth: 380,
  },
  loading: { paddingVertical: 24, alignItems: 'center' },
  card: {
    gap: 5,
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kind: { fontFamily: fonts.bold, fontSize: 8.5, letterSpacing: 1.2, color: colors.textMuted },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceRaised,
  },
  pillLive: { backgroundColor: colors.accentSoft },
  pillDanger: { backgroundColor: colors.dangerSoft },
  pillText: { fontFamily: fonts.bold, fontSize: 8, letterSpacing: 0.9, color: colors.text },
  title: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  meta: { fontFamily: fonts.medium, fontSize: 10.5, color: colors.textMuted },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
});
