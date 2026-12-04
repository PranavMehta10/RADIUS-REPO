import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, SerifText } from '@/components/ui/AppText';
import {
  eventKindLabel,
  formatEventDate,
  formatMoney,
  type EventSummary,
} from '@/lib/eventModel';
import { colors, fonts, radii } from '@/theme';

/** Discovery rail card for a real, published RADIUS event. */
export function EventRailCard({ event, width = 258 }: { event: EventSummary; width?: number }) {
  const start = new Date(event.startsAt);
  const day = Number.isNaN(start.getTime()) ? '' : String(start.getDate());
  const month = Number.isNaN(start.getTime())
    ? ''
    : start.toLocaleString('en-IN', { month: 'short' });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${event.title} at ${event.venueName}`}
      onPress={() => router.push({ pathname: '/events/[id]', params: { id: event.id } })}
      style={({ pressed }) => [styles.card, { width }, pressed && { opacity: 0.92 }]}>
      {event.coverUrl ? (
        <Image
          source={{ uri: event.coverUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={300}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.fallback]}>
          <Ionicons name="sparkles-outline" size={26} color={colors.accent} />
        </View>
      )}
      <LinearGradient
        colors={['rgba(8,8,8,0.05)', 'rgba(8,8,8,0.12)', 'rgba(6,4,5,0.94)']}
        locations={[0, 0.45, 0.9]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.dateTile}>
        <AppText style={styles.day}>{day}</AppText>
        <AppText style={styles.month}>{month.toUpperCase()}</AppText>
      </View>
      <View style={styles.content}>
        <View style={styles.categoryRow}>
          <View style={styles.dot} />
          <AppText style={styles.category}>{eventKindLabel(event.eventType).toUpperCase()}</AppText>
        </View>
        <SerifText size={26} style={styles.title} numberOfLines={2}>
          {event.title}
        </SerifText>
        <AppText style={styles.venue} numberOfLines={1}>
          {event.venueName}
        </AppText>
        <View style={styles.footer}>
          <View style={styles.timeRow}>
            <Ionicons name="time-outline" size={13} color={colors.textMuted} />
            <AppText style={styles.time}>{formatEventDate(event.startsAt, event.timezone)}</AppText>
          </View>
          <AppText style={styles.price}>
            {event.fromPrice > 0 ? `from ${formatMoney(event.fromPrice, event.currency)}` : 'Free'}
          </AppText>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    height: 300,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  fallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
  dateTile: {
    position: 'absolute',
    top: 13,
    left: 13,
    width: 48,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(8,8,8,0.66)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
  },
  day: { fontFamily: fonts.extrabold, fontSize: 17, color: colors.white, lineHeight: 19 },
  month: { fontFamily: fonts.bold, fontSize: 8, color: colors.accent, letterSpacing: 1 },
  content: { position: 'absolute', left: 16, right: 16, bottom: 16 },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 5 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.accent },
  category: { fontFamily: fonts.bold, fontSize: 8.5, letterSpacing: 1.2, color: colors.accent },
  title: { color: colors.white, lineHeight: 28 },
  venue: { fontFamily: fonts.medium, fontSize: 10.5, color: colors.textSecondary, marginTop: 3 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  time: { fontFamily: fonts.medium, fontSize: 10, color: colors.textMuted },
  price: { fontFamily: fonts.bold, fontSize: 10.5, color: colors.text },
});
