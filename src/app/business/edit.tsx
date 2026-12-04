import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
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
import { useApp } from '@/lib/AppContext';
import { updateBusinessProfile, uploadBusinessMedia } from '@/lib/businessApi';
import { useMyBusinesses } from '@/lib/useBusinesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';
import type { Facility, ImageRef } from '@/types';

const CATEGORIES = ['Restaurant', 'Café', 'Bakery', 'Bar', 'Experience'];

const FACILITIES: Facility[] = [
  'Parking',
  'Wi-Fi',
  'Outdoor seating',
  'Pet-friendly',
  'Vegetarian',
  'Full bar',
  'Card payments',
  'Wheelchair access',
  'Valet',
  'Family rooms',
];

export default function BusinessEditScreen() {
  const insets = useSafeAreaInsets();
  // Venue owner tools are private to the signed-in account, just like the
  // dashboard that links to them.
  const { ready } = useRequireAuth('/business/edit');
  const { businessAccount, haptic } = useApp();
  const { businesses } = useMyBusinesses();
  const live = businesses.find((venue) => venue.status === 'published') ?? businesses[0] ?? null;
  const { showToast } = useToast();

  const [name, setName] = useState(businessAccount.name);
  const [tagline, setTagline] = useState(businessAccount.tagline);
  const [description, setDescription] = useState(businessAccount.description);
  const [category, setCategory] = useState(businessAccount.category);
  const [cuisine, setCuisine] = useState(businessAccount.cuisine);
  const [address, setAddress] = useState(businessAccount.address);
  const [phone, setPhone] = useState(businessAccount.phone);
  const [costForTwo, setCostForTwo] = useState(String(businessAccount.costForTwo));
  const [instagram, setInstagram] = useState(businessAccount.instagram);
  const [hoursOpen, setHoursOpen] = useState(businessAccount.hours ?? '');
  const [hoursClose, setHoursClose] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [facilities, setFacilities] = useState<Facility[]>(businessAccount.facilities ?? []);
  const [cover, setCover] = useState<ImageRef>(businessAccount.cover);
  const [saving, setSaving] = useState(false);

  // Hydration runs in a microtask so the effect body never sets state
  // synchronously (React Compiler rule).
  useEffect(() => {
    if (!live || hydrated) return;
    Promise.resolve().then(() => {
      setName(live.name);
      setTagline(live.tagline ?? '');
      setDescription(live.description ?? '');
      setCuisine(live.cuisine ?? '');
      setAddress(live.addressLine1 ?? '');
      setPhone(live.phone ?? '');
      setCostForTwo(live.avgCostForTwo ? String(live.avgCostForTwo) : '');
      setInstagram(live.instagram ?? '');
      setHoursOpen(live.hours?.open ?? '');
      setHoursClose(live.hours?.close ?? '');
      setHydrated(true);
    });
  }, [live, hydrated]);

  const costValue = Number(costForTwo.replace(/[^0-9]/g, ''));
  const canSave =
    name.trim().length >= 2 &&
    tagline.trim().length >= 3 &&
    description.trim().length >= 20 &&
    cuisine.trim().length >= 2 &&
    address.trim().length >= 8 &&
    phone.trim().length >= 6 &&
    costValue > 0;

  const pickCover = async () => {
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          showToast('Photo access is needed to choose a cover');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 10],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]) {
        setCover(result.assets[0].uri);
        haptic();
      }
    } catch {
      showToast('Could not open your library in this preview');
    }
  };

  const toggleFacility = (facility: Facility) => {
    setFacilities((current) =>
      current.includes(facility)
        ? current.filter((item) => item !== facility)
        : [...current, facility],
    );
  };

  const save = async () => {
    if (!canSave) {
      showToast('Check the required business details first');
      return;
    }
    if (!live) {
      showToast('No live listing is linked to this account');
      return;
    }
    setSaving(true);
    try {
      // A newly picked photo is still a local file; publish it first.
      let coverPath = live.coverPath;
      const localCover =
        typeof cover === 'string'
          ? cover
          : cover && typeof cover === 'object' && 'uri' in cover && typeof cover.uri === 'string'
            ? cover.uri
            : null;
      if (localCover && !/^https?:/i.test(localCover)) {
        coverPath = await uploadBusinessMedia(live.id, localCover, 'cover');
      }
      await updateBusinessProfile(live.id, {
        name: name.trim(),
        tagline: tagline.trim(),
        description: description.trim(),
        cuisine: cuisine.trim(),
        phone: phone.trim(),
        instagram: instagram.trim() || null,
        address_line1: address.trim() || null,
        avg_cost_for_two: costValue,
        hours: {
          open: hoursOpen.trim() || undefined,
          close: hoursClose.trim() || undefined,
        },
        cover_path: coverPath,
      });
      haptic('success');
      showToast('Business profile updated', 'success');
      router.back();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not save the business profile');
    } finally {
      setSaving(false);
    }
  };

  if (!ready) return null;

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
          <AppText variant="title">Edit business</AppText>
          <AppText style={styles.headerHint}>LIVE ON RADIUS</AppText>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: 130 + insets.bottom }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR STOREFRONT</AppText>
          <SerifText size={33} lineHeight={36}>
            Make the first{'\n'}
            <SerifText size={33} italic color={colors.accent}>
              impression count.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            These details appear on your public RADIUS profile and are saved to your listing.
          </AppText>
        </View>

        <Pressable
          onPress={pickCover}
          style={styles.coverCard}
          accessibilityRole="button"
          accessibilityLabel="Change cover photo">
          <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" />
          <LinearGradient
            colors={['rgba(8,8,8,0.12)', 'rgba(6,4,5,0.86)']}
            locations={[0.3, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.coverTop}>
            <View style={styles.coverPill}>
              <Ionicons name="image-outline" size={10} color={colors.accent} />
              <AppText style={styles.coverPillText}>COVER PHOTO</AppText>
            </View>
          </View>
          <View style={styles.coverBottom}>
            <View style={styles.coverCopy}>
              <AppText style={styles.coverName}>{name || 'Your business name'}</AppText>
              <AppText style={styles.coverHint}>Tap to choose a new cover from your library</AppText>
            </View>
            <View style={styles.coverButton}>
              <Ionicons name="camera-outline" size={16} color={colors.white} />
            </View>
          </View>
        </Pressable>

        <View style={styles.section}>
          <SectionLabel index="01" title="The essentials" />
          <FormField
            label="Business name"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Miso & Ember"
            maxLength={48}
          />
          <FormField
            label="Short tagline"
            value={tagline}
            onChangeText={setTagline}
            placeholder="One line that sets the tone"
            maxLength={64}
            hint="Shown under your name on cards and your profile."
          />
          <FormField
            label="Description"
            value={description}
            onChangeText={setDescription}
            placeholder="Tell guests about the room, the menu and the experience."
            multiline
            maxLength={420}
            hint={`${description.length}/420 characters`}
          />
        </View>

        <View style={styles.section}>
          <SectionLabel index="02" title="Category & cuisine" />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}>
            {CATEGORIES.map((option) => (
              <Chip
                key={option}
                label={option}
                active={category === option}
                onPress={() => setCategory(option)}
              />
            ))}
          </ScrollView>
          <FormField
            label="Cuisine or style"
            value={cuisine}
            onChangeText={setCuisine}
            placeholder="e.g. Modern Pan-Asian"
            maxLength={44}
          />
          <FormField
            label="Average cost for two"
            value={costForTwo}
            onChangeText={setCostForTwo}
            placeholder="1800"
            prefix="₹"
            keyboardType="number-pad"
            maxLength={6}
            hint="A typical total for two, before offers. Menu prices are managed separately."
          />
        </View>

        <View style={styles.section}>
          <SectionLabel index="03" title="Find you & contact" />
          <FormField
            label="Address"
            value={address}
            onChangeText={setAddress}
            placeholder="Street, sector, city"
            multiline
            maxLength={120}
          />
          <FormField
            label="Phone"
            value={phone}
            onChangeText={setPhone}
            placeholder="+91 172 400 2211"
            keyboardType="phone-pad"
            maxLength={20}
          />
          <FormField
            label="Instagram"
            value={instagram}
            onChangeText={setInstagram}
            placeholder="@yourbusiness"
            maxLength={32}
            hint="Displayed as a social link on your profile."
          />
        </View>

        <View style={styles.section}>
          <SectionLabel index="04" title="Hours & facilities" />
          <View style={styles.hoursRow}>
            <View style={styles.hoursField}>
              <FormField
                label="Opens"
                value={hoursOpen}
                onChangeText={setHoursOpen}
                placeholder="12:00"
                maxLength={5}
                hint="24-hour time"
              />
            </View>
            <View style={styles.hoursField}>
              <FormField
                label="Closes"
                value={hoursClose}
                onChangeText={setHoursClose}
                placeholder="23:30"
                maxLength={5}
              />
            </View>
          </View>
          <AppText style={styles.facilityLabel}>FACILITIES</AppText>
          <View style={styles.facilityWrap}>
            {FACILITIES.map((facility) => {
              const active = facilities.includes(facility);
              return (
                <Pressable
                  key={facility}
                  onPress={() => toggleFacility(facility)}
                  style={[styles.facilityChip, active && styles.facilityChipActive]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: active }}>
                  <Ionicons
                    name={active ? 'checkmark' : 'add'}
                    size={12}
                    color={active ? colors.white : colors.textMuted}
                  />
                  <AppText
                    style={[styles.facilityText, active && { color: colors.white }]}>
                    {facility}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
          <AppText style={styles.facilityHint}>
            {facilities.length} selected. Facilities are shown in “Good to know” on your profile.
          </AppText>
        </View>

        <View style={styles.previewNote}>
          <View style={styles.previewIcon}>
            <Ionicons name="eye-outline" size={17} color={colors.accent} />
          </View>
          <View style={styles.previewCopy}>
            <AppText style={styles.previewTitle}>Shown on your public profile</AppText>
            <AppText style={styles.previewText}>
              Name, tagline, description, cuisine, contact details, hours and cover update your live
              RADIUS listing immediately.
            </AppText>
          </View>
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Menus, photos and reels are managed from their own tools in the business dashboard.
            Category and facilities are set at registration and reviewed by RADIUS.
          </AppText>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <Button
          label="Save changes"
          icon="checkmark"
          fullWidth
          loading={saving}
          disabled={!canSave}
          onPress={save}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function SectionLabel({ index, title }: { index: string; title: string }) {
  return (
    <View style={styles.sectionLabelRow}>
      <AppText style={styles.sectionIndex}>{index}</AppText>
      <AppText style={styles.sectionTitle}>{title}</AppText>
      <View style={styles.sectionLine} />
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
  headerSpacer: {
    width: 40,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
  },
  hero: {
    gap: 6,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.6,
    color: colors.accent,
  },
  lede: {
    marginTop: 6,
    maxWidth: 370,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17.5,
    color: colors.textSecondary,
  },
  coverCard: {
    height: 176,
    borderRadius: radii.xl,
    overflow: 'hidden',
    marginTop: 20,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  coverTop: {
    position: 'absolute',
    top: 11,
    left: 11,
  },
  coverPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.3)',
    backgroundColor: 'rgba(8,8,8,0.58)',
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  coverPillText: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  coverBottom: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 13,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  coverCopy: {
    flex: 1,
    gap: 2,
  },
  coverName: {
    fontFamily: fonts.bold,
    fontSize: 17,
    letterSpacing: -0.3,
    color: colors.text,
  },
  coverHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.textSecondary,
  },
  coverButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    marginTop: 28,
    gap: 13,
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 1,
  },
  sectionIndex: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 0.6,
    color: colors.accent,
  },
  sectionTitle: {
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.text,
  },
  sectionLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  chipRow: {
    gap: 7,
  },
  hoursRow: {
    flexDirection: 'row',
    gap: 10,
  },
  hoursField: {
    flex: 1,
  },
  facilityLabel: {
    marginTop: 4,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  facilityWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  facilityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  facilityChipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  facilityText: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    color: colors.textSecondary,
  },
  facilityHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
  },
  previewNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginTop: 28,
    padding: 13,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.18)',
    backgroundColor: colors.accentFaint,
  },
  previewIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCopy: {
    flex: 1,
    gap: 2,
  },
  previewTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    color: colors.text,
  },
  previewText: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 22,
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
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    backgroundColor: 'rgba(10,8,8,0.97)',
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
