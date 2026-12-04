import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { FormField } from '@/components/ui/FormField';
import { useToast } from '@/components/ui/Toast';
import {
  categoryLabelFor,
  createBusinessDraft,
  loadCategoryOptions,
  loadLocationOptions,
  type CategoryOption,
  type LocationOption,
} from '@/lib/businessApi';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';

const TYPES = ['restaurant', 'cafe', 'bar', 'venue', 'experience'] as const;
type BusinessType = (typeof TYPES)[number];

export default function BusinessRegisterScreen() {
  const insets = useSafeAreaInsets();
  const { ready } = useRequireAuth('/business/register');
  const { showToast } = useToast();

  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [tagline, setTagline] = useState('');
  const [description, setDescription] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('restaurant');
  const [cuisine, setCuisine] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [cost, setCost] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [cityId, setCityId] = useState<string | null>(null);
  const [sectorId, setSectorId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([loadLocationOptions(), loadCategoryOptions()])
      .then(([locationRows, categoryRows]) => {
        if (!alive) return;
        setLocations(locationRows);
        setCategories(categoryRows);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setOptionsError(error instanceof Error ? error.message : 'Could not load locations.');
      });
    return () => {
      alive = false;
    };
  }, []);

  const cities = locations.filter((location) => location.kind === 'city');
  const sectors = cityId
    ? locations.filter((location) => location.kind === 'sector' && location.cityId === cityId)
    : [];
  const selectedCity = cities.find((city) => city.id === cityId) ?? null;
  const locationId = sectorId ?? cityId;
  const locationSummary = sectorId
    ? sectors.find((sector) => sector.id === sectorId)?.name ?? ''
    : selectedCity?.name ?? '';

  const submit = useCallback(async () => {
    if (name.trim().length < 2) {
      showToast('Add your restaurant name');
      return;
    }
    if (!locationId) {
      showToast('Choose a city and, if you can, a sector');
      return;
    }
    setSaving(true);
    try {
      await createBusinessDraft({
        name,
        tagline,
        description,
        businessType,
        locationId,
        categoryId,
        cuisine,
        phone,
        addressLine1: address,
        avgCostForTwo: cost.trim() ? Number(cost.replace(/[^0-9.]/g, '')) : null,
      });
      showToast('Draft created. Add photos and a menu, then submit for review.', 'success');
      router.replace('/business/manage');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not create the listing');
    } finally {
      setSaving(false);
    }
  }, [
    address,
    businessType,
    categoryId,
    cost,
    cuisine,
    description,
    locationId,
    name,
    phone,
    showToast,
    tagline,
  ]);

  if (!ready) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton
          icon="arrow-back"
          size={40}
          variant="glass"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">List your restaurant</AppText>
          <AppText style={styles.headerHint}>STEP 1 · THE BASICS</AppText>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: 140 + insets.bottom }]}>
        <SerifText size={32} lineHeight={35}>
          Put your kitchen{'\n'}
          <SerifText size={32} italic color={colors.accent}>
            on the map.
          </SerifText>
        </SerifText>
        <AppText style={styles.lede}>
          You stay in control. Your listing stays a private draft until RADIUS reviews it — no
          guest sees it before that.
        </AppText>

        <Section eyebrow="Identity" title="What is the place called?" />
        <FormField
          label="Restaurant name"
          value={name}
          onChangeText={setName}
          placeholder="e.g. Saffron Loft"
          maxLength={120}
        />
        <FormField
          label="One-line tagline"
          value={tagline}
          onChangeText={setTagline}
          placeholder="e.g. Kashmiri feasts, cooked slowly"
          maxLength={160}
        />
        <FormField
          label="Description"
          value={description}
          onChangeText={setDescription}
          placeholder="Tell guests about the room, the cooking and the experience."
          multiline
          maxLength={4000}
        />

        <Section eyebrow="Format" title="What kind of venue is it?" />
        <View style={styles.chipRow}>
          {TYPES.map((type) => (
            <Chip
              key={type}
              label={categoryLabelFor(type)}
              active={businessType === type}
              onPress={() => setBusinessType(type)}
            />
          ))}
        </View>

        {categories.length > 0 ? (
          <>
            <AppText style={styles.fieldLabel}>PRIMARY CATEGORY</AppText>
            <View style={styles.chipRow}>
              {categories.map((category) => (
                <Chip
                  key={category.id}
                  label={category.name}
                  active={categoryId === category.id}
                  onPress={() => setCategoryId(category.id)}
                />
              ))}
            </View>
          </>
        ) : null}

        <FormField
          label="Cuisine"
          value={cuisine}
          onChangeText={setCuisine}
          placeholder="e.g. North Indian, Kashmiri"
          maxLength={80}
        />

        <Section eyebrow="Location" title="Where should guests find you?" />
        {optionsError ? (
          <AppText style={styles.error}>{optionsError}</AppText>
        ) : (
          <>
            <AppText style={styles.fieldLabel}>CITY</AppText>
            <View style={styles.chipRow}>
              {cities.map((city) => (
                <Chip
                  key={city.id}
                  label={city.name}
                  active={cityId === city.id}
                  onPress={() => {
                    setCityId(city.id);
                    setSectorId(null);
                  }}
                />
              ))}
            </View>
            {sectors.length > 0 ? (
              <>
                <AppText style={styles.fieldLabel}>SECTOR / AREA</AppText>
                <View style={styles.chipRow}>
                  {sectors.map((sector) => (
                    <Chip
                      key={sector.id}
                      label={sector.name}
                      active={sectorId === sector.id}
                      onPress={() => setSectorId(sector.id)}
                    />
                  ))}
                </View>
              </>
            ) : null}
            {locationSummary ? (
              <View style={styles.locationNote}>
                <Ionicons name="location-outline" size={13} color={colors.accent} />
                <AppText style={styles.locationText}>
                  Guests will find you under {locationSummary}
                  {selectedCity && sectorId ? `, ${selectedCity.name}` : ''}
                </AppText>
              </View>
            ) : null}
          </>
        )}

        <FormField
          label="Street address"
          value={address}
          onChangeText={setAddress}
          placeholder="Shop number, market or building"
          maxLength={200}
        />

        <Section eyebrow="Contact" title="How do guests reach you?" />
        <FormField
          label="Phone"
          value={phone}
          onChangeText={setPhone}
          placeholder="+91 98765 43210"
          keyboardType="phone-pad"
          maxLength={32}
        />
        <FormField
          label="Average cost for two"
          value={cost}
          onChangeText={setCost}
          placeholder="1200"
          keyboardType="number-pad"
          prefix="₹"
        />

        <View style={styles.reviewNote}>
          <Ionicons name="shield-checkmark-outline" size={15} color={colors.accent} />
          <AppText style={styles.reviewText}>
            You become the owner of this listing automatically. Only RADIUS reviewers can approve
            it, and every decision is recorded in the approval audit trail.
          </AppText>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <Button
          label={saving ? 'Creating draft…' : 'Create draft listing'}
          icon="arrow-forward"
          onPress={submit}
          disabled={saving}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function Section({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <View style={styles.section}>
      <AppText style={styles.sectionEyebrow}>{eyebrow.toUpperCase()}</AppText>
      <SerifText size={22} lineHeight={26}>
        {title}
      </SerifText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  headerCopy: { gap: 2 },
  headerHint: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.4,
    color: colors.accent,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  lede: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  section: { marginTop: spacing.lg, gap: 4 },
  sectionEyebrow: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.4,
    color: colors.textMuted,
  },
  fieldLabel: {
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  locationNote: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  locationText: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  error: { fontFamily: fonts.medium, fontSize: 12, color: colors.danger },
  reviewNote: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    gap: 8,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reviewText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    backgroundColor: 'rgba(8,8,8,0.94)',
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
