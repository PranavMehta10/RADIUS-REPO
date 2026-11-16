import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button, IconButton } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/lib/AppContext';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';

interface Reward {
  id: string;
  title: string;
  detail: string;
  cost: number;
  icon: keyof typeof Ionicons.glyphMap;
  tag?: string;
}

const REWARDS: Reward[] = [
  {
    id: 'reward-coffee',
    title: 'A coffee on the house',
    detail: 'Any filter coffee or flat white at a participating café.',
    cost: 400,
    icon: 'cafe-outline',
    tag: 'EVERYDAY',
  },
  {
    id: 'reward-dessert',
    title: 'Dessert for the table',
    detail: 'One dessert of your choice with any two mains.',
    cost: 750,
    icon: 'ice-cream-outline',
  },
  {
    id: 'reward-table',
    title: 'Priority table',
    detail: 'A held window seat or corner table at selected restaurants.',
    cost: 1200,
    icon: 'restaurant-outline',
    tag: 'POPULAR',
  },
  {
    id: 'reward-tasting',
    title: "Chef's tasting for two",
    detail: 'A five-course tasting menu for two at Miso & Ember.',
    cost: 2400,
    icon: 'sparkles-outline',
    tag: 'SIGNATURE',
  },
];

const TIERS = [
  { name: 'Insider', at: 0 },
  { name: 'Gold', at: 1000 },
  { name: 'Black', at: 2000 },
];

const EARN_WAYS = [
  { icon: 'calendar-outline', title: 'Keep a table', detail: '150 points per completed demo booking' },
  { icon: 'videocam-outline', title: 'Share a review', detail: '80 points per review with media' },
  { icon: 'bookmark-outline', title: 'Build a short list', detail: '20 points for every new saved place' },
] as const;

const POINTS_HISTORY = [
  { label: 'Review · Café Lumen', date: '4 days ago', amount: 80 },
  { label: 'Booking · Nocturne', date: '12 days ago', amount: 150 },
  { label: 'Saved place · Terrace House', date: '3 weeks ago', amount: 20 },
  { label: 'Welcome bonus', date: 'Member since 2024', amount: 500 },
];

export default function RewardsScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth();
  const { profile, haptic } = useApp();
  const { showToast } = useToast();
  const [claimed, setClaimed] = useState<string[]>([]);
  const [confirmTarget, setConfirmTarget] = useState<Reward | null>(null);

  const progress = Math.min(1, profile.points / profile.nextTierPoints);
  const pointsLeft = Math.max(0, profile.nextTierPoints - profile.points);
  const spent = useMemo(
    () =>
      claimed.reduce(
        (sum, id) => sum + (REWARDS.find((reward) => reward.id === id)?.cost ?? 0),
        0,
      ),
    [claimed],
  );
  const available = profile.points - spent;

  if (!ready) return null;

  const redeem = () => {
    if (!confirmTarget) return;
    if (available < confirmTarget.cost) {
      showToast('Not enough demo points for this reward');
      return;
    }
    setClaimed((current) => [...current, confirmTarget.id]);
    haptic('success');
    showToast(`${confirmTarget.title} added to your demo wallet`, 'success');
    setConfirmTarget(null);
  };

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
          <AppText variant="title">Rewards</AppText>
          <AppText style={styles.headerHint}>RADIUS GOLD · DEMO</AppText>
        </View>
        <IconButton
          icon="gift-outline"
          size={40}
          variant="glass"
          accessibilityLabel="Reward information"
          onPress={() => showToast('Points and rewards are simulated on this device')}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>A LITTLE BACK</AppText>
          <SerifText size={35} lineHeight={38}>
            Good taste{'\n'}
            <SerifText size={35} italic color={colors.accent}>
              pays off.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Earn points for the places you visit and the reviews you share, then trade them for small
            pleasures.
          </AppText>
        </View>

        <View style={styles.pointsCard}>
          <View style={styles.pointsTop}>
            <View>
              <AppText style={styles.pointsEyebrow}>AVAILABLE POINTS</AppText>
              <View style={styles.pointsRow}>
                <AppText style={styles.pointsValue}>{available.toLocaleString('en-IN')}</AppText>
                <AppText style={styles.pointsSuffix}>pts</AppText>
              </View>
            </View>
            <View style={styles.tierBadge}>
              <Ionicons name="sparkles" size={11} color={colors.white} />
              <AppText style={styles.tierBadgeText}>{profile.tier.toUpperCase()}</AppText>
            </View>
          </View>

          <View style={styles.progressBlock}>
            <View style={styles.progressCopy}>
              <AppText style={styles.progressLabel}>
                {progress >= 1 ? 'Top tier reached' : `${pointsLeft} points to Black`}
              </AppText>
              <AppText style={styles.progressHint}>
                {profile.points.toLocaleString('en-IN')} / {profile.nextTierPoints.toLocaleString('en-IN')}
              </AppText>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
            </View>
            <View style={styles.tierRow}>
              {TIERS.map((tier) => {
                const active = profile.points >= tier.at;
                return (
                  <View key={tier.name} style={styles.tierItem}>
                    <View style={[styles.tierDot, active && styles.tierDotActive]} />
                    <AppText style={[styles.tierName, active && { color: colors.text }]}>
                      {tier.name}
                    </AppText>
                  </View>
                );
              })}
            </View>
          </View>

          {spent > 0 ? (
            <View style={styles.spentRow}>
              <Ionicons name="checkmark-circle" size={13} color={colors.accent} />
              <AppText style={styles.spentText}>
                {claimed.length} reward{claimed.length === 1 ? '' : 's'} claimed · {spent} demo points
                used
              </AppText>
            </View>
          ) : null}
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <AppText style={styles.sectionEyebrow}>REDEEM</AppText>
            <SerifText size={27}>Choose a reward</SerifText>
          </View>
          <AppText style={styles.sectionHint}>SAMPLE ONLY</AppText>
        </View>

        <View style={styles.rewardList}>
          {REWARDS.map((reward) => {
            const isClaimed = claimed.includes(reward.id);
            const canAfford = available >= reward.cost;
            return (
              <View key={reward.id} style={[styles.rewardCard, isClaimed && styles.rewardClaimed]}>
                <View style={styles.rewardIcon}>
                  <Ionicons name={reward.icon} size={20} color={colors.accent} />
                </View>
                <View style={styles.rewardCopy}>
                  <View style={styles.rewardTitleRow}>
                    <AppText style={styles.rewardTitle}>{reward.title}</AppText>
                    {reward.tag ? (
                      <AppText style={styles.rewardTag}>{reward.tag}</AppText>
                    ) : null}
                  </View>
                  <AppText style={styles.rewardDetail}>{reward.detail}</AppText>
                  <View style={styles.rewardFooter}>
                    <View style={styles.costRow}>
                      <Ionicons name="flash" size={11} color={colors.accent} />
                      <AppText style={styles.costText}>{reward.cost} points</AppText>
                    </View>
                    {isClaimed ? (
                      <View style={styles.claimedPill}>
                        <Ionicons name="checkmark" size={11} color={colors.white} />
                        <AppText style={styles.claimedText}>CLAIMED</AppText>
                      </View>
                    ) : (
                      <Button
                        label={canAfford ? 'Redeem' : 'Locked'}
                        size="sm"
                        variant={canAfford ? 'primary' : 'secondary'}
                        disabled={!canAfford}
                        onPress={() => setConfirmTarget(reward)}
                      />
                    )}
                  </View>
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <AppText style={styles.sectionEyebrow}>HOW IT WORKS</AppText>
            <SerifText size={27}>Ways to earn</SerifText>
          </View>
        </View>

        <View style={styles.earnCard}>
          {EARN_WAYS.map((way, index) => (
            <View
              key={way.title}
              style={[styles.earnRow, index !== EARN_WAYS.length - 1 && styles.earnRowBorder]}>
              <View style={styles.earnIcon}>
                <Ionicons name={way.icon} size={16} color={colors.textSecondary} />
              </View>
              <View style={styles.earnCopy}>
                <AppText style={styles.earnTitle}>{way.title}</AppText>
                <AppText style={styles.earnDetail}>{way.detail}</AppText>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <AppText style={styles.sectionEyebrow}>LEDGER</AppText>
            <SerifText size={27}>Recent points</SerifText>
          </View>
        </View>

        <View style={styles.historyCard}>
          {POINTS_HISTORY.map((entry, index) => (
            <View
              key={entry.label}
              style={[styles.historyRow, index !== POINTS_HISTORY.length - 1 && styles.historyBorder]}>
              <View style={styles.historyCopy}>
                <AppText style={styles.historyLabel}>{entry.label}</AppText>
                <AppText style={styles.historyDate}>{entry.date}</AppText>
              </View>
              <AppText style={styles.historyAmount}>+{entry.amount}</AppText>
            </View>
          ))}
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Loyalty is a demonstration. Points, tiers and claimed rewards are simulated locally, are
            not redeemable and do not sync to a real account.
          </AppText>
        </View>
      </ScrollView>

      <BottomSheet
        visible={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title="Redeem this reward?"
        subtitle="This is a demonstration wallet. Nothing will be charged or issued.">
        {confirmTarget ? (
          <View style={styles.sheet}>
            <View style={styles.sheetSummary}>
              <View style={styles.sheetIcon}>
                <Ionicons name={confirmTarget.icon} size={22} color={colors.accent} />
              </View>
              <View style={styles.sheetCopy}>
                <AppText style={styles.sheetTitle}>{confirmTarget.title}</AppText>
                <AppText style={styles.sheetDetail}>{confirmTarget.detail}</AppText>
              </View>
            </View>
            <View style={styles.sheetRow}>
              <AppText style={styles.sheetLabel}>BALANCE</AppText>
              <AppText style={styles.sheetValue}>{available} points</AppText>
            </View>
            <View style={styles.sheetRow}>
              <AppText style={styles.sheetLabel}>COST</AppText>
              <AppText style={styles.sheetValue}>{confirmTarget.cost} points</AppText>
            </View>
            <View style={styles.sheetDivider} />
            <View style={styles.sheetRow}>
              <AppText style={styles.sheetLabel}>REMAINING</AppText>
              <AppText style={[styles.sheetValue, { color: colors.accent }]}>
                {available - confirmTarget.cost} points
              </AppText>
            </View>
            <Button
              label="Claim reward"
              icon="gift-outline"
              fullWidth
              onPress={redeem}
              style={styles.sheetButton}
            />
            <Button
              label="Not now"
              variant="ghost"
              fullWidth
              onPress={() => setConfirmTarget(null)}
            />
          </View>
        ) : null}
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
  content: {
    paddingTop: 12,
  },
  hero: {
    paddingHorizontal: spacing.lg,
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
    maxWidth: 370,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  pointsCard: {
    marginHorizontal: spacing.lg,
    marginTop: 22,
    padding: 18,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.2)',
    backgroundColor: colors.surface,
    gap: 18,
  },
  pointsTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  pointsEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 1.1,
    color: colors.textMuted,
  },
  pointsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
    marginTop: 4,
  },
  pointsValue: {
    fontFamily: fonts.extrabold,
    fontSize: 42,
    lineHeight: 44,
    letterSpacing: -1.4,
    color: colors.text,
  },
  pointsSuffix: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.accent,
    paddingBottom: 5,
  },
  tierBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  tierBadgeText: {
    fontFamily: fonts.extrabold,
    fontSize: 7,
    letterSpacing: 0.7,
    color: colors.white,
  },
  progressBlock: {
    gap: 8,
  },
  progressCopy: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressLabel: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.textSecondary,
  },
  progressHint: {
    fontFamily: fonts.bold,
    fontSize: 9,
    color: colors.textMuted,
  },
  progressTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  tierRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  tierItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  tierDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.surfaceRaised,
  },
  tierDotActive: {
    backgroundColor: colors.accent,
  },
  tierName: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  spentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  spentText: {
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginTop: 30,
    marginBottom: 13,
    gap: 12,
  },
  sectionEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.4,
    color: colors.accent,
    marginBottom: 5,
  },
  sectionHint: {
    fontFamily: fonts.bold,
    fontSize: 7,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  rewardList: {
    paddingHorizontal: spacing.lg,
    gap: 10,
  },
  rewardCard: {
    flexDirection: 'row',
    gap: 12,
    padding: 13,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  rewardClaimed: {
    borderColor: 'rgba(208,0,50,0.22)',
    backgroundColor: colors.accentFaint,
  },
  rewardIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rewardCopy: {
    flex: 1,
    gap: 4,
  },
  rewardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  rewardTitle: {
    flex: 1,
    fontFamily: fonts.bold,
    fontSize: 12.5,
    color: colors.text,
  },
  rewardTag: {
    fontFamily: fonts.bold,
    fontSize: 6,
    letterSpacing: 0.7,
    color: colors.accent,
  },
  rewardDetail: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  rewardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  costRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  costText: {
    fontFamily: fonts.bold,
    fontSize: 9.5,
    color: colors.accent,
  },
  claimedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  claimedText: {
    fontFamily: fonts.extrabold,
    fontSize: 7,
    letterSpacing: 0.7,
    color: colors.white,
  },
  earnCard: {
    marginHorizontal: spacing.lg,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    overflow: 'hidden',
  },
  earnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 13,
  },
  earnRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  earnIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  earnCopy: {
    flex: 1,
    gap: 1,
  },
  earnTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  earnDetail: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.textMuted,
  },
  historyCard: {
    marginHorizontal: spacing.lg,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    overflow: 'hidden',
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
  },
  historyBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  historyCopy: {
    flex: 1,
    gap: 1,
  },
  historyLabel: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.text,
  },
  historyDate: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.textMuted,
  },
  historyAmount: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.accent,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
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
  sheet: {
    gap: 8,
  },
  sheetSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    marginBottom: 6,
  },
  sheetIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCopy: {
    flex: 1,
    gap: 2,
  },
  sheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 12.5,
    color: colors.text,
  },
  sheetDetail: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  sheetLabel: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  sheetValue: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  sheetDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  sheetButton: {
    marginTop: 10,
  },
});
