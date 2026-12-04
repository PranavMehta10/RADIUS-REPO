import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScalePressable } from '@/components/ui/ScalePressable';
import { SearchBar } from '@/components/ui/SearchBar';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/lib/AppContext';
import { CURRENT_LOCATION, PLACES, POPULAR_PLACES } from '@/data/places';
import { colors, fonts, radii, spacing } from '@/theme';
import type { Place } from '@/types';

const KIND_ICON = {
  current: 'navigate',
  locality: 'location-outline',
  landmark: 'flag-outline',
  city: 'business-outline',
} as const;

export default function LocationScreen() {
  const insets = useSafeAreaInsets();
  const { location, setLocation, haptic } = useApp();
  const { showToast } = useToast();

  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return PLACES.filter((place) =>
      `${place.label} ${place.area} ${place.city} ${place.subtitle ?? ''}`.toLowerCase().includes(term),
    );
  }, [query]);

  const groups = useMemo(
    () => ({
      cities: PLACES.filter((place) => place.kind === 'city'),
      localities: PLACES.filter((place) => place.kind === 'locality'),
      landmarks: PLACES.filter((place) => place.kind === 'landmark'),
    }),
    [],
  );

  const choose = (place: Place) => {
    setLocation(place);
    haptic('medium');
    showToast(`Exploring around ${place.label}`, 'success');
    router.back();
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 4 }]}>
      <View style={styles.header}>
        <IconButton
          icon="close"
          onPress={() => router.back()}
          accessibilityLabel="Close location picker"
          variant="dark"
          size={40}
        />
        <AppText variant="title">Your destination</AppText>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 30 }]}
      >
        <View style={styles.copy}>
          <AppText style={styles.eyebrow}>DRIVE THE DISCOVERY</AppText>
          <SerifText size={36} lineHeight={39}>
            Where are we{'\n'}exploring <SerifText size={36} italic color={colors.accent}>today?</SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Change your destination and every recommendation, distance and result follows. Search a
            city, sector, locality or landmark.
          </AppText>
        </View>

        <View style={styles.searchWrap}>
          <SearchBar
            value={query}
            onChangeText={setQuery}
            placeholder="Search city, sector or landmark"
            autoFocus={false}
            rightLabel={query ? 'Clear' : undefined}
            onRightPress={() => setQuery('')}
          />
        </View>

        {!query.trim() ? (
          <>
            <ScalePressable
              onPress={() => choose(CURRENT_LOCATION)}
              style={styles.currentCard}
              scaleTo={0.985}
            >
              <View style={styles.currentIcon}>
                <Ionicons name="navigate" size={20} color={colors.white} />
              </View>
              <View style={styles.currentCopy}>
                <AppText style={styles.currentEyebrow}>USE MY CURRENT LOCATION</AppText>
                <AppText style={styles.currentTitle}>{CURRENT_LOCATION.area}</AppText>
                <AppText style={styles.currentHint}>
                  Approximate area · we never share your precise location
                </AppText>
              </View>
              {location.id === CURRENT_LOCATION.id ? (
                <Ionicons name="checkmark-circle" size={21} color={colors.accent} />
              ) : (
                <Ionicons name="arrow-forward" size={18} color={colors.textMuted} />
              )}
            </ScalePressable>

            <View style={styles.suggestionsWrap}>
              <AppText variant="label" style={styles.sectionLabel}>
                Popular right now
              </AppText>
              <View style={styles.chipWrap}>
                {POPULAR_PLACES.slice(0, 4).map((place) => (
                  <Chip
                    key={place.id}
                    label={place.label}
                    size="sm"
                    active={place.id === location.id}
                    onPress={() => choose(place)}
                  />
                ))}
              </View>
            </View>

            <PlaceGroup
              title="Cities"
              places={groups.cities}
              activeId={location.id}
              onChoose={choose}
            />
            <PlaceGroup
              title="Sectors & localities"
              places={groups.localities}
              activeId={location.id}
              onChoose={choose}
            />
            <PlaceGroup
              title="Landmarks"
              places={groups.landmarks}
              activeId={location.id}
              onChoose={choose}
            />
          </>
        ) : results.length > 0 ? (
          <View style={styles.results}>
            <AppText variant="label" style={styles.sectionLabel}>
              {results.length} place{results.length === 1 ? '' : 's'}
            </AppText>
            {results.map((place) => (
              <PlaceRow
                key={place.id}
                place={place}
                active={place.id === location.id}
                onChoose={choose}
              />
            ))}
          </View>
        ) : (
          <EmptyState
            icon="location-outline"
            title="No place found"
            message="Try a nearby sector, a city like Chandigarh, or a landmark such as Sukhna Lake."
            actionLabel="Clear search"
            onAction={() => setQuery('')}
            compact
          />
        )}

        <View style={styles.footnote}>
          <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.footnoteText}>
            Destinations are sample locations around Panchkula, Chandigarh and Mohali.
            Changing one updates the distances and recommendations across the app.
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

function PlaceGroup({
  title,
  places,
  activeId,
  onChoose,
}: {
  title: string;
  places: Place[];
  activeId: string;
  onChoose: (place: Place) => void;
}) {
  return (
    <View style={styles.group}>
      <AppText variant="label" style={styles.sectionLabel}>
        {title}
      </AppText>
      <View style={styles.rows}>
        {places.map((place) => (
          <PlaceRow key={place.id} place={place} active={place.id === activeId} onChoose={onChoose} />
        ))}
      </View>
    </View>
  );
}

function PlaceRow({ place, active, onChoose }: { place: Place; active: boolean; onChoose: (place: Place) => void }) {
  return (
    <ScalePressable
      onPress={() => onChoose(place)}
      scaleTo={0.987}
      style={[styles.row, active && styles.rowActive]}>
      <View style={[styles.rowIcon, active && styles.rowIconActive]}>
        <Ionicons
          name={KIND_ICON[place.kind]}
          size={17}
          color={active ? colors.white : colors.textSecondary}
        />
      </View>
      <View style={styles.rowCopy}>
        <AppText style={styles.rowTitle}>{place.label}</AppText>
        <AppText style={styles.rowHint}>
          {place.kind === 'landmark' ? place.subtitle ?? place.city : place.area}
        </AppText>
      </View>
      {active ? (
        <View style={styles.activePill}>
          <AppText style={styles.activeText}>HERE</AppText>
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={15} color={colors.textMuted} />
      )}
    </ScalePressable>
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
    paddingVertical: 8,
  },
  headerSpacer: {
    width: 40,
  },
  content: {
    paddingTop: 18,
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
    maxWidth: 380,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  searchWrap: {
    paddingHorizontal: spacing.lg,
    marginTop: 22,
  },
  currentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    marginHorizontal: spacing.lg,
    marginTop: 20,
    padding: 15,
    borderRadius: radii.lg,
    backgroundColor: 'rgba(208,0,50,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.22)',
  },
  currentIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  currentCopy: {
    flex: 1,
    gap: 3,
  },
  copy: {
    paddingHorizontal: spacing.lg,
    marginTop: 22,
  },
  currentEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.3,
    color: colors.accent,
  },
  currentTitle: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  currentHint: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.textMuted,
  },
  suggestionsWrap: {
    paddingHorizontal: spacing.lg,
    marginTop: 24,
    gap: 12,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: 9.5,
    marginBottom: 10,
  },
  group: {
    marginTop: 26,
    paddingHorizontal: spacing.lg,
  },
  rows: {
    gap: 7,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  rowActive: {
    borderColor: 'rgba(208,0,50,0.34)',
    backgroundColor: 'rgba(208,0,50,0.05)',
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  rowIconActive: {
    backgroundColor: colors.accent,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.text,
  },
  rowHint: {
    fontFamily: fonts.regular,
    fontSize: 10,
    color: colors.textMuted,
  },
  activePill: {
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: colors.accentSoft,
  },
  activeText: {
    fontFamily: fonts.extrabold,
    fontSize: 7.5,
    letterSpacing: 1,
    color: colors.accent,
  },
  results: {
    paddingHorizontal: spacing.lg,
    paddingTop: 24,
    gap: 7,
  },
  footnote: {
    flexDirection: 'row',
    gap: 7,
    marginHorizontal: spacing.lg,
    marginTop: 32,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footnoteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    color: colors.textMuted,
  },
});