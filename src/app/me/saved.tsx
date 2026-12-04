import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BusinessCard } from '@/components/business/BusinessCard';
import { AppText, SerifText } from '@/components/ui/AppText';
import { IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { getBusiness } from '@/data/businesses';
import { useApp } from '@/lib/AppContext';
import { listPublishedBusinesses } from '@/lib/businessApi';
import { fetchSavedReels, type SavedReel } from '@/lib/reelsApi';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, spacing } from '@/theme';
import type { Business, CategoryId } from '@/types';

const FILTERS: { key: CategoryId | 'all'; label: string }[] = [
  { key: 'all', label: 'All saved' },
  { key: 'restaurants', label: 'Restaurants' },
  { key: 'cafes', label: 'Cafés' },
  { key: 'bars', label: 'Bars' },
  { key: 'bakeries', label: 'Bakeries' },
];

export default function SavedScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth();
  const { savedBusinessIds, savedPostIds, hydrated } = useApp();
  const [filter, setFilter] = useState<CategoryId | 'all'>('all');
  const [liveBusinesses, setLiveBusinesses] = useState<Business[]>([]);
  const [savedReels, setSavedReels] = useState<SavedReel[]>([]);

  useEffect(() => {
    listPublishedBusinesses().then(setLiveBusinesses).catch(() => setLiveBusinesses([]));
  }, []);

  // Saved reels live in Supabase (post_saves); resolve them to displayable
  // cards so they can be opened again from the Feed.
  useEffect(() => {
    let active = true;
    fetchSavedReels(savedPostIds)
      .then((reels) => {
        if (active) setSavedReels(reels);
      })
      .catch(() => {
        if (active) setSavedReels([]);
      });
    return () => {
      active = false;
    };
  }, [savedPostIds]);

  // Keep the order the guest saved things in; resolve live and demo listings.
  const saved = useMemo(
    () =>
      savedBusinessIds
        .map(
          (savedId) =>
            liveBusinesses.find((business) => business.id === savedId) ?? getBusiness(savedId),
        )
        .filter((business): business is Business => Boolean(business)),
    [liveBusinesses, savedBusinessIds],
  );

  const visible = useMemo(
    () =>
      filter === 'all'
        ? saved
        : saved.filter((business) => business.categoryId === filter),
    [filter, saved],
  );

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
          <AppText variant="title">Saved places</AppText>
          <AppText style={styles.headerHint}>
            {hydrated ? `${saved.length} kept for later` : 'Loading…'}
          </AppText>
        </View>
        <IconButton
          icon="search-outline"
          size={40}
          variant="glass"
          accessibilityLabel="Find more places"
          onPress={() => router.push('/search')}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR SHORT LIST</AppText>
          <SerifText size={35} lineHeight={38}>
            Kept for{'\n'}
            <SerifText size={35} italic color={colors.accent}>
              later.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            The rooms you want to return to, the tables you have not tried yet, and the places worth
            crossing the city for.
          </AppText>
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
                  ? saved.length
                  : saved.filter((business) => business.categoryId === item.key).length
              }
              onPress={() => setFilter(item.key)}
            />
          ))}
        </ScrollView>

        {!hydrated ? (
          <View style={styles.loadingNote}>
            <Ionicons name="hourglass-outline" size={15} color={colors.textMuted} />
            <AppText style={styles.loadingText}>Restoring your saved places…</AppText>
          </View>
        ) : visible.length > 0 ? (
          <View style={styles.list}>
            {visible.map((business) => (
              <BusinessCard key={business.id} business={business} variant="compact" />
            ))}
          </View>
        ) : saved.length === 0 ? (
          <EmptyState
            icon="bookmark-outline"
            title="Nothing saved yet"
            message="Tap the bookmark on any place to keep it here. Your list is stored on this device."
            actionLabel="Start exploring"
            onAction={() => router.push('/search')}
          />
        ) : (
          <EmptyState
            icon="funnel-outline"
            title="Nothing in this category"
            message="You have saved places, just not in this category yet. Try another filter or find something new."
            actionLabel="Show all saved"
            onAction={() => setFilter('all')}
            compact
          />
        )}

        {savedReels.length > 0 ? (
          <View style={styles.reelSection}>
            <View style={styles.reelHeader}>
              <AppText style={styles.eyebrow}>YOUR REELS</AppText>
              <AppText style={styles.reelTitle}>Saved reels</AppText>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.reelRow}>
              {savedReels.map((reel) => (
                <ScalePressable
                  key={reel.id}
                  scaleTo={0.97}
                  style={styles.reelCard}
                  accessibilityRole="button"
                  accessibilityLabel={`Open saved reel from ${reel.businessName}`}
                  onPress={() =>
                    router.push({ pathname: '/feed', params: { postId: reel.id } })
                  }>
                  {reel.cover ? (
                    <Image
                      source={reel.cover}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      transition={200}
                    />
                  ) : null}
                  <LinearGradient
                    colors={['rgba(8,8,8,0.1)', 'rgba(6,4,5,0.92)']}
                    locations={[0.3, 1]}
                    style={StyleSheet.absoluteFill}
                  />
                  <View style={styles.reelPlay}>
                    <Ionicons name="play" size={13} color={colors.white} />
                  </View>
                  <View style={styles.reelCopy}>
                    <AppText style={styles.reelName} numberOfLines={1}>
                      {reel.businessName}
                    </AppText>
                    {reel.caption ? (
                      <AppText style={styles.reelCaption} numberOfLines={2}>
                        {reel.caption}
                      </AppText>
                    ) : null}
                  </View>
                </ScalePressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {saved.length > 0 ? (
          <View style={styles.tipCard}>
            <View style={styles.tipIcon}>
              <Ionicons name="sparkles" size={17} color={colors.accent} />
            </View>
            <View style={styles.tipCopy}>
              <AppText style={styles.tipTitle}>Make a short list for tonight</AppText>
              <AppText style={styles.tipText}>
                Filter your saved places by mood in Search, then compare distance and offers before
                you book.
              </AppText>
            </View>
            <IconButton
              icon="arrow-forward"
              size={34}
              iconSize={15}
              variant="dark"
              accessibilityLabel="Search saved places"
              onPress={() => router.push('/search')}
            />
          </View>
        ) : null}

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Saved places are stored locally with AsyncStorage. They do not sync across devices in
            this demonstration.
          </AppText>
        </View>

        {saved.length > 0 ? (
          <AppText style={styles.clearHint}>
            Remove a place with the bookmark on its card.
          </AppText>
        ) : null}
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
    maxWidth: 360,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  filterRow: {
    gap: 7,
    paddingHorizontal: spacing.lg,
    paddingTop: 22,
    paddingBottom: 16,
  },
  list: {
    gap: 9,
    paddingHorizontal: spacing.lg,
  },
  loadingNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.lg,
    paddingVertical: 24,
  },
  loadingText: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textMuted,
  },
  reelSection: {
    marginTop: 28,
    gap: 12,
  },
  reelHeader: {
    paddingHorizontal: spacing.lg,
    gap: 6,
  },
  reelTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  reelRow: {
    gap: 10,
    paddingHorizontal: spacing.lg,
  },
  reelCard: {
    width: 132,
    height: 186,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'flex-end',
  },
  reelPlay: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(8,8,8,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 1,
  },
  reelCopy: {
    padding: 10,
    gap: 2,
  },
  reelName: {
    fontFamily: fonts.bold,
    fontSize: 11.5,
    color: colors.text,
  },
  reelCaption: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 12.5,
    color: colors.textMuted,
  },
  tipCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginHorizontal: spacing.lg,
    marginTop: 26,
    padding: 13,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.2)',
    backgroundColor: colors.accentFaint,
  },
  tipIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipCopy: {
    flex: 1,
    gap: 2,
  },
  tipTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  tipText: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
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
  clearHint: {
    marginTop: 12,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
});
