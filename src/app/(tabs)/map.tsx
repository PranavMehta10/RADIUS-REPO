import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';

import { BusinessCard } from '@/components/business/BusinessCard';
import { AppText } from '@/components/ui/AppText';
import { IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { RatingBadge } from '@/components/ui/Rating';
import { SearchBar } from '@/components/ui/SearchBar';
import { BUSINESSES } from '@/data/businesses';
import { useApp } from '@/lib/AppContext';
import { distanceKm, formatDistance } from '@/lib/utils';
import { colors, fonts, layout, radii, shadows, spacing } from '@/theme';
import type { Business } from '@/types';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'food', label: 'Food' },
  { key: 'drinks', label: 'Drinks' },
  { key: 'culture', label: 'Culture' },
  { key: 'play', label: 'Play' },
] as const;

type MapFilter = (typeof FILTERS)[number]['key'];

const FILTER_CATEGORIES: Record<MapFilter, string[]> = {
  all: [],
  food: ['restaurants', 'cafes', 'bakeries'],
  drinks: ['bars'],
  culture: ['concerts', 'comedy', 'movies', 'entertainment', 'workshops'],
  play: ['sports', 'activities', 'shopping'],
};

export default function MapScreen() {
  const insets = useSafeAreaInsets();
  const { location, isBusinessSaved, toggleSavedBusiness, haptic } = useApp();
  const [mode, setMode] = useState<'map' | 'list'>('map');
  const [filter, setFilter] = useState<MapFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const nearby = useMemo(
    () => BUSINESSES.filter((business) => business.city === location.city),
    [location.city],
  );

  const filtered = useMemo(() => {
    if (filter === 'all') return nearby;
    const categories = FILTER_CATEGORIES[filter];
    return nearby.filter((business) => categories.includes(business.categoryId));
  }, [filter, nearby]);

  const selected = useMemo(
    () => filtered.find((business) => business.id === selectedId) ?? filtered[0],
    [filtered, selectedId],
  );

  const points = useMemo(() => {
    if (filtered.length === 0) return [];
    const lats = filtered.map((business) => business.lat);
    const lngs = filtered.map((business) => business.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const latRange = maxLat - minLat || 0.01;
    const lngRange = maxLng - minLng || 0.01;
    return filtered.map((business, index) => {
      const x = 15 + ((business.lng - minLng) / lngRange) * 64;
      const y = 27 + ((maxLat - business.lat) / latRange) * 36;
      return {
        business,
        x,
        y,
        // nudge repeated coordinates apart for legibility
        nudge: index % 3 === 0 ? 0 : index % 3 === 1 ? 3.2 : -3.2,
      };
    });
  }, [filtered]);

  const nearest = useMemo(
    () =>
      [...filtered].sort(
        (a, b) => distanceKm(a, location) - distanceKm(b, location),
      )[0],
    [filtered, location],
  );

  const recenter = () => {
    if (nearest) {
      setSelectedId(nearest.id);
      haptic();
    }
  };

  const selectedSaved = selected ? isBusinessSaved(selected.id) : false;

  return (
    <View style={styles.root}>
      <View style={styles.mapLayer} pointerEvents="none">
        <MapCanvas />
        <View style={styles.mapVignette} />
      </View>

      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 4 }]}>
        <View style={styles.topRow}>
          <View style={styles.locationBlock}>
            <AppText style={styles.eyebrow}>EXPLORING AROUND</AppText>
            <Pressable onPress={() => router.push('/location')} style={styles.locationRow}>
              <AppText style={styles.locationText} numberOfLines={1}>
                {location.area}
              </AppText>
              <Ionicons name="chevron-down" size={13} color={colors.accent} />
            </Pressable>
          </View>
          <View style={styles.viewSwitch}>
            {(
              [
                ['map', 'Map'],
                ['list', 'List'],
              ] as const
            ).map(([key, label]) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === key }}
                onPress={() => {
                  setMode(key);
                  haptic();
                }}
                style={[styles.switchItem, mode === key && styles.switchItemActive]}>
                <Ionicons
                  name={key === 'map' ? 'map' : 'list'}
                  size={13}
                  color={mode === key ? colors.white : colors.textSecondary}
                />
                <AppText style={[styles.switchText, mode === key && styles.switchTextActive]}>
                  {label}
                </AppText>
              </Pressable>
            ))}
          </View>
        </View>

        <SearchBar
          placeholder="Search this area"
          onPress={() => router.push('/search')}
          onFilter={() => router.push('/search?filters=1')}
          style={styles.searchBar}
        />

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
              onPress={() => {
                setFilter(item.key);
                setSelectedId(null);
              }}
            />
          ))}
        </ScrollView>
      </View>

      {mode === 'map' ? (
        <>
          {filtered.length > 0 ? (
            <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
              {points.map(({ business, x, y, nudge }) => {
                const active = selected?.id === business.id;
                return (
                  <Pressable
                    key={business.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${business.name}, ${business.categoryLabel}`}
                    onPress={() => {
                      setSelectedId(business.id);
                      haptic();
                    }}
                    style={[
                      styles.pinWrap,
                      {
                        left: `${x + nudge * 0.18}%`,
                        top: `${y}%`,
                        zIndex: active ? 10 : 2,
                      },
                    ]}>
                    <View style={[styles.pin, active && styles.pinActive]}>
                      <Ionicons
                        name={pinIcon(business)}
                        size={14}
                        color={active ? colors.white : colors.accent}
                      />
                    </View>
                    {active ? (
                      <View style={styles.pinLabel}>
                        <AppText style={styles.pinLabelText} numberOfLines={1}>
                          {business.name}
                        </AppText>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View style={[styles.controls, { top: insets.top + 196 }]}>
            <IconButton
              icon="locate"
              size={40}
              variant="dark"
              iconSize={18}
              accessibilityLabel="Recentre map"
              onPress={recenter}
            />
            <IconButton
              icon="search-outline"
              size={40}
              variant="dark"
              iconSize={18}
              accessibilityLabel="Search the map"
              onPress={() => router.push('/search')}
            />
          </View>

          <View style={styles.mapStamp} pointerEvents="none">
            <Ionicons name="map-outline" size={11} color={colors.textMuted} />
            <AppText style={styles.mapStampText}>ILLUSTRATIVE MAP · NOT LIVE NAVIGATION</AppText>
          </View>

          {filtered.length === 0 ? (
            <View style={styles.emptyMap}>
              <EmptyState
                icon="map-outline"
                title="Nothing this way"
                message={`No ${filter} places around ${location.label}. Try another filter or destination.`}
                actionLabel="Show everything"
                onAction={() => setFilter('all')}
                compact
              />
            </View>
          ) : selected ? (
            <View style={[styles.previewWrap, { bottom: layout.tabBarContentInset + 12 }]}>
              <Pressable
                onPress={() =>
                  router.push({ pathname: '/business/[id]', params: { id: selected.id } })
                }
                style={styles.preview}>
                <View style={styles.previewImageWrap}>
                  <View style={styles.previewImage}>
                    <Image source={selected.cover} style={StyleSheet.absoluteFill} contentFit="cover" />
                  </View>
                  <RatingBadge value={selected.rating} size={10} />
                </View>
                <View style={styles.previewCopy}>
                  <AppText style={styles.previewEyebrow}>{selected.categoryLabel.toUpperCase()}</AppText>
                  <AppText style={styles.previewTitle} numberOfLines={1}>
                    {selected.name}
                  </AppText>
                  <AppText style={styles.previewMeta} numberOfLines={1}>
                    {selected.cuisine} · {formatDistance(distanceKm(selected, location))}
                  </AppText>
                  <View style={styles.previewStatus}>
                    <View style={[styles.statusDot, !selected.openNow && styles.statusDotClosed]} />
                    <AppText style={styles.previewStatusText}>
                      {selected.hours.close && selected.hours.close !== '—'
                        ? selected.openNow
                          ? `Open until ${selected.hours.close}`
                          : 'Opens later'
                        : 'Hours not listed'}
                    </AppText>
                  </View>
                </View>
                <View style={styles.previewActions}>
                  <IconButton
                    icon={selectedSaved ? 'bookmark' : 'bookmark-outline'}
                    size={34}
                    iconSize={16}
                    variant="dark"
                    color={selectedSaved ? colors.accent : colors.text}
                    accessibilityLabel={selectedSaved ? 'Remove saved place' : 'Save place'}
                    onPress={() => {
                      toggleSavedBusiness(selected.id);
                      haptic();
                    }}
                  />
                  <IconButton
                    icon="arrow-forward"
                    size={34}
                    iconSize={16}
                    variant="accent"
                    accessibilityLabel="View place"
                    onPress={() =>
                      router.push({ pathname: '/business/[id]', params: { id: selected.id } })
                    }
                  />
                </View>
              </Pressable>
              <AppText style={styles.swipeHint}>
                {filtered.length} places in view · tap a pin to preview
              </AppText>
            </View>
          ) : null}
        </>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.listContent,
            { paddingTop: Math.max(insets.top, 14) + 226, paddingBottom: layout.tabBarContentInset + 24 },
          ]}>
          <View style={styles.listHeader}>
            <AppText variant="h3">{filtered.length} places in this radius</AppText>
            <AppText style={styles.listHint}>Sorted by editorial pick</AppText>
          </View>
          <View style={styles.list}>
            {filtered.map((business) => (
              <BusinessCard key={business.id} business={business} variant="compact" />
            ))}
          </View>
          {filtered.length === 0 ? (
            <EmptyState
              icon="map-outline"
              title="Nothing this way"
              message="Try changing the map filter or your destination."
              actionLabel="Show everything"
              onAction={() => setFilter('all')}
              compact
            />
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

function pinIcon(business: Business) {
  if (['restaurants', 'cafes', 'bakeries'].includes(business.categoryId)) return 'restaurant';
  if (business.categoryId === 'bars') return 'wine';
  if (['concerts', 'comedy', 'movies'].includes(business.categoryId)) return 'musical-notes';
  if (['sports', 'activities'].includes(business.categoryId)) return 'basketball';
  return 'sparkles';
}

function MapCanvas() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 400 700" preserveAspectRatio="xMidYMid slice">
      <Rect width="400" height="700" fill="#0B090A" />
      <Rect x="0" y="0" width="400" height="700" fill="#0B090A" />
      <Path d="M-20 610 L420 120 L440 170 L10 690 Z" fill="#171112" />
      <Path d="M-30 250 L430 430 L420 470 L-40 292 Z" fill="#141011" />
      <Path
        d="M330 -20 C300 90 360 160 330 250 C305 330 360 400 340 480 C320 570 380 650 360 720"
        stroke="#241017"
        strokeWidth="44"
        fill="none"
        opacity="0.9"
      />
      <Path
        d="M0 585 C80 560 140 600 210 570 C280 540 330 590 400 560"
        stroke="#241017"
        strokeWidth="20"
        fill="none"
        opacity="0.85"
      />
      <G opacity="0.85">
        <Rect x="48" y="170" width="58" height="40" rx="4" fill="#151112" />
        <Rect x="130" y="128" width="82" height="52" rx="5" fill="#120F10" />
        <Rect x="246" y="210" width="52" height="70" rx="5" fill="#120F10" />
        <Rect x="90" y="330" width="64" height="46" rx="4" fill="#181213" />
        <Rect x="190" y="316" width="98" height="56" rx="5" fill="#120F10" />
        <Rect x="68" y="450" width="90" height="58" rx="5" fill="#181213" />
        <Rect x="280" y="470" width="54" height="44" rx="4" fill="#120F10" />
      </G>
      <G stroke="#2C1A1F" fill="none" strokeLinecap="round">
        <Path d="M0 110 L400 190" strokeWidth="18" />
        <Path d="M0 290 L400 360" strokeWidth="22" />
        <Path d="M0 480 L400 445" strokeWidth="14" />
        <Path d="M70 -20 L110 720" strokeWidth="16" />
        <Path d="M205 -20 L225 720" strokeWidth="20" />
        <Path d="M300 -20 L345 720" strokeWidth="13" />
        <Path d="M0 660 L400 610" strokeWidth="10" />
      </G>
      <G stroke="#3A2027" fill="none" strokeWidth="1" opacity="0.65">
        <Path d="M0 110 L400 190" />
        <Path d="M0 290 L400 360" />
        <Path d="M0 480 L400 445" />
        <Path d="M70 -20 L110 720" />
        <Path d="M205 -20 L225 720" />
        <Path d="M300 -20 L345 720" />
      </G>
      <G stroke="#3E2229" strokeWidth="1" opacity="0.4" strokeDasharray="2 5">
        <Path d="M0 200 L400 275" />
        <Path d="M0 395 L400 410" />
        <Path d="M155 -20 L180 720" />
        <Path d="M-10 550 L410 510" />
      </G>
      <G fill="#1A1013" opacity="0.95">
        <Circle cx="118" cy="240" r="26" />
        <Circle cx="330" cy="540" r="34" />
        <Circle cx="52" cy="395" r="20" />
      </G>
      <G fill="#241418" opacity="0.55">
        <Circle cx="118" cy="240" r="22" />
        <Circle cx="330" cy="540" r="30" />
      </G>
      <G fill="#57343D" opacity="0.55" fontSize="6" fontFamily="Manrope_600SemiBold" letterSpacing="1.6">
        <SvgText x="52" y="166">SECTOR 6</SvgText>
        <SvgText x="268" y="256">SECTOR 17</SvgText>
        <SvgText x="180" y="430">SECTOR 9</SvgText>
        <SvgText x="286" y="558">SUKHNA</SvgText>
        <SvgText x="42" y="540">SECTOR 20</SvgText>
      </G>
    </Svg>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  mapLayer: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
  },
  mapVignette: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(8,8,8,0.16)',
  },
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    zIndex: 30,
    paddingHorizontal: spacing.lg,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  locationBlock: {
    flex: 1,
    gap: 2,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.4,
    color: colors.textMuted,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  locationText: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.text,
    flexShrink: 1,
  },
  viewSwitch: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(12,9,9,0.7)',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    ...shadows.nav,
  },
  switchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: radii.pill,
  },
  switchItemActive: {
    backgroundColor: colors.accent,
  },
  switchText: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    color: colors.textSecondary,
  },
  switchTextActive: {
    color: colors.white,
    fontFamily: fonts.bold,
  },
  searchBar: {
    backgroundColor: 'rgba(14,16,17,0.86)',
    borderColor: 'rgba(255,255,255,0.14)',
  },
  filterRow: {
    gap: 7,
    paddingTop: 2,
    paddingBottom: 4,
  },
  pinWrap: {
    position: 'absolute',
    alignItems: 'center',
    marginLeft: -18,
    marginTop: -18,
  },
  pin: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(10,8,8,0.88)',
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.5)',
    ...shadows.card,
  },
  pinActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
    transform: [{ scale: 1.12 }],
  },
  pinLabel: {
    marginTop: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(8,8,8,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.35)',
    maxWidth: 130,
  },
  pinLabelText: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    color: colors.text,
  },
  controls: {
    position: 'absolute',
    right: spacing.lg,
    gap: 8,
    zIndex: 12,
  },
  mapStamp: {
    position: 'absolute',
    left: spacing.lg,
    bottom: 230,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  mapStampText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  previewWrap: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    zIndex: 25,
    gap: 8,
  },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: radii.xl,
    backgroundColor: 'rgba(17,19,20,0.94)',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    ...shadows.nav,
  },
  previewImageWrap: {
    position: 'relative',
  },
  previewImage: {
    width: 82,
    height: 92,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  previewCopy: {
    flex: 1,
    gap: 2,
  },
  previewEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 7.5,
    letterSpacing: 1.1,
    color: colors.accent,
  },
  previewTitle: {
    fontFamily: fonts.display,
    fontSize: 18,
    lineHeight: 21,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    color: colors.text,
  },
  previewMeta: {
    fontFamily: fonts.regular,
    fontSize: 10,
    color: colors.textSecondary,
  },
  previewStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 3,
  },
  statusDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  statusDotClosed: {
    backgroundColor: colors.textMuted,
  },
  previewStatusText: {
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.textMuted,
  },
  previewActions: {
    gap: 7,
  },
  swipeHint: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    color: colors.textMuted,
    textAlign: 'center',
  },
  emptyMap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '34%',
    zIndex: 20,
  },
  listContent: {
    paddingBottom: 20,
  },
  listHeader: {
    paddingHorizontal: spacing.lg,
    gap: 3,
    marginBottom: 12,
  },
  listHint: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    color: colors.textMuted,
  },
  list: {
    gap: 9,
    paddingHorizontal: spacing.lg,
  },
});
