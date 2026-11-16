import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatCost } from '@/lib/utils';
import { colors, fonts, radii } from '@/theme';
import type { EventItem } from '@/types';
import { AppText, SerifText } from '../ui/AppText';

export function EventCard({ event, width = 265 }: { event: EventItem; width?: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        router.push({ pathname: '/business/[id]', params: { id: event.businessId } })
      }
      style={({ pressed }) => [styles.card, { width }, pressed && { opacity: 0.92 }]}>
      <Image source={event.image} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
      <LinearGradient
        colors={['rgba(8,8,8,0.05)', 'rgba(8,8,8,0.08)', 'rgba(6,4,5,0.93)']}
        locations={[0, 0.45, 0.9]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.dateTile}>
        <AppText style={styles.day}>{event.day}</AppText>
        <AppText style={styles.month}>{event.month.toUpperCase()}</AppText>
      </View>
      <View style={styles.content}>
        <View style={styles.categoryRow}>
          <View style={styles.categoryDot} />
          <AppText style={styles.category}>{event.category.toUpperCase()}</AppText>
        </View>
        <SerifText size={27} style={styles.title} numberOfLines={2}>
          {event.title}
        </SerifText>
        <AppText style={styles.venue} numberOfLines={1}>
          {event.venue}
        </AppText>
        <View style={styles.footer}>
          <View style={styles.timeRow}>
            <Ionicons name="time-outline" size={13} color={colors.textMuted} />
            <AppText style={styles.time}>{event.time}</AppText>
          </View>
          <AppText style={styles.price}>from {formatCost(event.priceFrom)}</AppText>
        </View>
      </View>
    </Pressable>
  );
}

export function EventRow({ event }: { event: EventItem }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        router.push({ pathname: '/business/[id]', params: { id: event.businessId } })
      }
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}>
      <View style={styles.rowDate}>
        <AppText style={styles.rowDay}>{event.day}</AppText>
        <AppText style={styles.rowMonth}>{event.month.toUpperCase()}</AppText>
      </View>
      <Image source={event.image} style={styles.rowImage} contentFit="cover" transition={250} />
      <View style={styles.rowBody}>
        <AppText variant="title" style={styles.rowTitle} numberOfLines={1}>
          {event.title}
        </AppText>
        <AppText style={styles.rowVenue} numberOfLines={1}>
          {event.venue}
        </AppText>
        <View style={styles.rowMeta}>
          <AppText style={styles.rowMetaText}>{event.time}</AppText>
          <View style={styles.metaDot} />
          <AppText style={styles.rowMetaText}>{event.category}</AppText>
        </View>
      </View>
      <View style={styles.rowPriceWrap}>
        <AppText style={styles.rowPrice}>{formatCost(event.priceFrom)}</AppText>
        <Ionicons name="arrow-forward" size={14} color={colors.textMuted} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    height: 310,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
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
  day: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    color: colors.white,
    lineHeight: 19,
  },
  month: {
    fontFamily: fonts.bold,
    fontSize: 8,
    color: colors.accent,
    letterSpacing: 1,
  },
  content: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 5,
  },
  categoryDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  category: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.2,
    color: colors.accent,
  },
  title: {
    color: colors.white,
    lineHeight: 29,
  },
  venue: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.textSecondary,
    marginTop: 3,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  time: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    color: colors.textMuted,
  },
  price: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    color: colors.text,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 11,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowDate: {
    width: 34,
    alignItems: 'center',
  },
  rowDay: {
    fontFamily: fonts.extrabold,
    fontSize: 16,
    color: colors.text,
    lineHeight: 18,
  },
  rowMonth: {
    fontFamily: fonts.bold,
    fontSize: 8,
    color: colors.accent,
    letterSpacing: 0.8,
  },
  rowImage: {
    width: 64,
    height: 64,
    borderRadius: 13,
  },
  rowBody: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 13.5,
  },
  rowVenue: {
    fontFamily: fonts.regular,
    fontSize: 10,
    color: colors.textMuted,
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  rowMetaText: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textSecondary,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: colors.textMuted,
  },
  rowPriceWrap: {
    alignItems: 'flex-end',
    gap: 8,
  },
  rowPrice: {
    fontFamily: fonts.bold,
    fontSize: 10,
    color: colors.text,
  },
});
