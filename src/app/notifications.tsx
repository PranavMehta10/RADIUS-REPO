import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/Toast';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';

type Filter = 'all' | 'bookings' | 'offers' | 'social';

interface DemoNotification {
  id: string;
  kind: Exclude<Filter, 'all'>;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  time: string;
  group: 'Today' | 'Earlier';
  href?: string;
}

const NOTIFICATIONS: DemoNotification[] = [
  {
    id: 'notif-booking',
    kind: 'bookings',
    icon: 'calendar-outline',
    title: 'Your table at Miso & Ember is held',
    body: 'Saturday at 8:00 PM for 2 guests · RDS-8421. This is a demo reservation.',
    time: '12 min ago',
    group: 'Today',
    href: '/me/bookings',
  },
  {
    id: 'notif-offer',
    kind: 'offers',
    icon: 'pricetag-outline',
    title: 'A little extra at Nocturne',
    body: 'Two-for-one on the After Hours list, Tuesday to Thursday. Sample offer.',
    time: '1 hr ago',
    group: 'Today',
    href: '/business/nocturne',
  },
  {
    id: 'notif-social',
    kind: 'social',
    icon: 'heart-outline',
    title: 'Aditi liked your review',
    body: '“The cardamom bun is worth the drive.” Social activity is simulated.',
    time: '3 hr ago',
    group: 'Today',
    href: '/me/reviews',
  },
  {
    id: 'notif-nearby',
    kind: 'offers',
    icon: 'sparkles-outline',
    title: 'Three new places near Sector 16',
    body: 'A bakery, a listening bar and a weekend pottery studio joined the sample edit.',
    time: 'Yesterday',
    group: 'Earlier',
    href: '/search',
  },
  {
    id: 'notif-reel',
    kind: 'social',
    icon: 'videocam-outline',
    title: 'Your reel is ready to share',
    body: 'Café Lumen posted a new reel. Customer videos are sample media in this demo.',
    time: 'Yesterday',
    group: 'Earlier',
    href: '/feed',
  },
  {
    id: 'notif-reminder',
    kind: 'bookings',
    icon: 'alarm-outline',
    title: 'Dinner tomorrow?',
    body: 'This is the reminder you would receive before a live booking.',
    time: '2 days ago',
    group: 'Earlier',
    href: '/me/bookings',
  },
];

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'offers', label: 'Offers' },
  { key: 'social', label: 'Social' },
];

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  // This inbox is personal: it references reservations and activity. Guests are
  // sent to the auth modal instead of seeing the sample notifications.
  const { ready } = useRequireAuth('/notifications');
  const { showToast } = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [readIds, setReadIds] = useState<string[]>(['notif-reminder', 'notif-nearby']);

  const visible = useMemo(
    () =>
      filter === 'all'
        ? NOTIFICATIONS
        : NOTIFICATIONS.filter((item) => item.kind === filter),
    [filter],
  );

  const groups = useMemo(
    () => ['Today', 'Earlier'] as const,
    [],
  );

  const unread = NOTIFICATIONS.filter((item) => !readIds.includes(item.id)).length;

  const open = (item: DemoNotification) => {
    setReadIds((current) =>
      current.includes(item.id) ? current : [...current, item.id],
    );
    if (item.href) router.push(item.href as never);
  };

  if (!ready) return null;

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
          <AppText variant="title">Notifications</AppText>
          <AppText style={styles.headerHint}>
            {unread > 0 ? `${unread} unread · demo` : 'All caught up · demo'}
          </AppText>
        </View>
        <Pressable
          onPress={() => {
            setReadIds(NOTIFICATIONS.map((item) => item.id));
            showToast('All notifications marked read');
          }}
          style={styles.markButton}
          accessibilityRole="button">
          <AppText style={styles.markText}>Mark all</AppText>
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>KEEP IN THE LOOP</AppText>
          <SerifText size={34} lineHeight={37}>
            Small things,{'\n'}
            <SerifText size={34} italic color={colors.accent}>
              worth knowing.
            </SerifText>
          </SerifText>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {FILTERS.map((item) => (
            <Chip
              key={item.key}
              label={item.label}
              size="sm"
              active={filter === item.key}
              count={
                item.key === 'all'
                  ? NOTIFICATIONS.length
                  : NOTIFICATIONS.filter((notification) => notification.kind === item.key).length
              }
              onPress={() => setFilter(item.key)}
            />
          ))}
        </ScrollView>

        {visible.length === 0 ? (
          <EmptyState
            icon="notifications-off-outline"
            title="Nothing here yet"
            message="When there is something worth telling you about, it will land here."
            compact
          />
        ) : (
          groups.map((group) => {
            const items = visible.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <View key={group} style={styles.group}>
                <AppText style={styles.groupLabel}>{group.toUpperCase()}</AppText>
                <View style={styles.groupCard}>
                  {items.map((item, index) => {
                    const isRead = readIds.includes(item.id);
                    return (
                      <Pressable
                        key={item.id}
                        onPress={() => open(item)}
                        accessibilityRole="button"
                        style={({ pressed }) => [
                          styles.notification,
                          index !== items.length - 1 && styles.notificationBorder,
                          !isRead && styles.notificationUnread,
                          pressed && { opacity: 0.72 },
                        ]}>
                        <View style={[styles.iconBubble, !isRead && styles.iconBubbleUnread]}>
                          <Ionicons
                            name={item.icon}
                            size={17}
                            color={isRead ? colors.textSecondary : colors.accent}
                          />
                        </View>
                        <View style={styles.notificationCopy}>
                          <View style={styles.titleRow}>
                            <AppText
                              style={[styles.notificationTitle, !isRead && styles.notificationTitleUnread]}>
                              {item.title}
                            </AppText>
                            {!isRead ? <View style={styles.unreadDot} /> : null}
                          </View>
                          <AppText style={styles.notificationBody}>{item.body}</AppText>
                          <AppText style={styles.notificationTime}>{item.time}</AppText>
                        </View>
                        <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })
        )}

        <Pressable
          onPress={() => router.push('/settings')}
          style={styles.settingsRow}
          accessibilityRole="button">
          <View style={styles.settingsIcon}>
            <Ionicons name="options-outline" size={16} color={colors.textSecondary} />
          </View>
          <View style={styles.settingsCopy}>
            <AppText style={styles.settingsTitle}>Choose what reaches you</AppText>
            <AppText style={styles.settingsText}>
              Booking reminders, offers and nearby suggestions live in Settings.
            </AppText>
          </View>
          <Ionicons name="arrow-forward" size={15} color={colors.textSecondary} />
        </Pressable>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            This inbox is sample content. Reading and marking notifications updates this device only;
            no push service is connected.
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
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  headerHint: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.9,
    color: colors.accent,
  },
  markButton: {
    minWidth: 54,
    alignItems: 'flex-end',
    paddingVertical: 8,
  },
  markText: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    color: colors.textSecondary,
  },
  content: {
    paddingHorizontal: spacing.lg,
  },
  hero: {
    paddingTop: 16,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.7,
    color: colors.accent,
    marginBottom: 12,
  },
  filterRow: {
    gap: 7,
    paddingTop: 22,
    paddingBottom: 2,
  },
  group: {
    marginTop: 24,
    gap: 9,
  },
  groupLabel: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.2,
    color: colors.textMuted,
  },
  groupCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    overflow: 'hidden',
  },
  notification: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    padding: 13,
  },
  notificationBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  notificationUnread: {
    backgroundColor: 'rgba(208,0,50,0.025)',
  },
  iconBubble: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBubbleUnread: {
    backgroundColor: colors.accentSoft,
  },
  notificationCopy: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  notificationTitle: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  notificationTitleUnread: {
    fontFamily: fonts.bold,
    color: colors.text,
  },
  unreadDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.accent,
  },
  notificationBody: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    color: colors.textMuted,
  },
  notificationTime: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.6,
    color: colors.textMuted,
    marginTop: 2,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginTop: 26,
    padding: 13,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.2)',
    backgroundColor: colors.accentFaint,
  },
  settingsIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsCopy: {
    flex: 1,
    gap: 2,
  },
  settingsTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  settingsText: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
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
