import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button, IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useApp } from '@/lib/AppContext';
import {
  createMenuItem,
  createMenuSection,
  deleteMenuItem,
  loadMenu,
  updateMenuItem,
  uploadBusinessMedia,
  type LoadedMenuSection,
  type MenuItemInput,
} from '@/lib/businessApi';
import { useMyBusinesses } from '@/lib/useBusinesses';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { formatCost, formatPortion, formatServings, QUANTITY_UNITS } from '@/lib/utils';
import { colors, fonts, radii, spacing } from '@/theme';
import type { ImageRef, MenuItem, QuantityUnit } from '@/types';

interface DraftItem {
  id: string;
  sectionId: string;
  name: string;
  description: string;
  price: string;
  image?: ImageRef;
  /** Storage path of an already published dish photo, kept across edits. */
  imagePath?: string | null;
  quantity: string;
  unit: QuantityUnit;
  servings: string;
  portion: string;
}

const UNITS = QUANTITY_UNITS.filter((unit) => unit.key !== 'custom');

/** Ids are generated outside the component so render stays pure. */
let idCounter = 0;
function createId(prefix: string) {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

export default function BusinessMenuScreen() {
  const insets = useSafeAreaInsets();
  // Menu editing belongs to the venue owner's signed-in account.
  const { ready } = useRequireAuth('/business/menu');
  const { haptic } = useApp();
  const { showToast } = useToast();
  // The signed-in owner's own listing; RLS only returns venues they belong to.
  // A published venue is the one whose menu guests can actually see.
  const { businesses: myBusinesses, status: businessesStatus } = useMyBusinesses();
  const listing =
    myBusinesses.find((business) => business.status === 'published') ?? myBusinesses[0] ?? null;
  const businessId = listing?.id;

  const [sections, setSections] = useState<LoadedMenuSection[]>([]);
  const [menuState, setMenuState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [menuError, setMenuError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<DraftItem | null>(null);
  const [newSectionOpen, setNewSectionOpen] = useState(false);
  const [sectionName, setSectionName] = useState('');

  const refresh = useCallback(async () => {
    if (!businessId) return;
    const rows = await loadMenu(businessId);
    setSections(rows);
    setMenuError(null);
    setMenuState('ready');
  }, [businessId]);

  useEffect(() => {
    if (!businessId) return;
    let alive = true;
    loadMenu(businessId)
      .then((rows) => {
        if (alive) {
          setSections(rows);
          setMenuError(null);
          setMenuState('ready');
        }
      })
      .catch((error: unknown) => {
        if (alive) {
          setMenuError(error instanceof Error ? error.message : 'Could not load your menu.');
          setMenuState('error');
        }
      });
    return () => {
      alive = false;
    };
  }, [businessId]);

  const menuLoading =
    businessesStatus === 'loading' || (businessId ? menuState === 'loading' : false);

  const totalItems = useMemo(
    () => sections.reduce((sum, section) => sum + section.items.length, 0),
    [sections],
  );

  const openNew = (sectionId: string) => {
    setDraft({
      id: createId('menu'),
      sectionId,
      name: '',
      description: '',
      price: '',
      quantity: '',
      unit: 'g',
      servings: '',
      portion: '',
    });
  };

  const openEdit = (sectionId: string, item: MenuItem) => {
    const section = sections.find((row) => row.id === sectionId);
    setDraft({
      id: item.id,
      sectionId,
      name: item.name,
      description: item.description ?? '',
      price: String(item.price),
      image: item.image,
      imagePath: section?.itemImagePaths[item.id] ?? null,
      quantity: item.quantity != null ? String(item.quantity) : '',
      unit: item.unit ?? 'g',
      servings: item.servings != null ? String(item.servings) : '',
      portion: item.portion ?? '',
    });
  };

  const save = async () => {
    if (!draft || !businessId) return;
    const section = sections.find((row) => row.id === draft.sectionId);
    if (!section) return;

    const name = draft.name.trim();
    const price = Number(draft.price.replace(/[^0-9.]/g, ''));
    if (name.length < 2 || !price) {
      showToast('Add a name and a price for the dish');
      return;
    }

    const input: MenuItemInput = {
      name,
      description: draft.description.trim() || null,
      price: Math.round(price),
      isAvailable: true,
      isSignature: false,
      imagePath: draft.imagePath ?? null,
    };

    if (draft.portion.trim()) {
      input.portionLabel = draft.portion.trim();
    } else {
      const quantity = Number(draft.quantity);
      if (draft.quantity.trim() && quantity > 0) {
        input.portionQuantity = quantity;
        input.portionUnit = draft.unit;
      }
    }

    const servings = Number(draft.servings);
    if (draft.servings.trim() && servings > 0) input.servings = servings;

    setSaving(true);
    try {
      // A newly picked photo lives on the device until it is uploaded.
      if (draft.image && typeof draft.image === 'string' && !/^https?:/i.test(draft.image)) {
        input.imagePath = await uploadBusinessMedia(businessId, draft.image, 'menu');
      }
      const exists = section.items.some((item) => item.id === draft.id);
      if (exists) {
        await updateMenuItem(draft.id, input);
      } else {
        await createMenuItem(businessId, section.id, input, section.items.length);
      }
      await refresh();
      haptic('success');
      showToast('Menu updated on RADIUS', 'success');
      setDraft(null);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not save the dish');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!draft || !businessId) return;
    setSaving(true);
    try {
      await deleteMenuItem(draft.id);
      await refresh();
      haptic('medium');
      showToast('Dish removed from the menu');
      setDraft(null);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not remove the dish');
    } finally {
      setSaving(false);
    }
  };

  const addSection = async () => {
    if (!businessId) return;
    const name = sectionName.trim();
    if (name.length < 2) {
      showToast('Give the section a name');
      return;
    }
    setSaving(true);
    try {
      await createMenuSection(businessId, name, sections.length);
      await refresh();
      setSectionName('');
      setNewSectionOpen(false);
      showToast('Section added', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not add the section');
    } finally {
      setSaving(false);
    }
  };

  const pickImage = async () => {
    if (!draft) return;
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          showToast('Photo access is needed to choose a dish photo');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        setDraft({ ...draft, image: result.assets[0].uri });
        haptic();
      }
    } catch {
      showToast('Could not open your library in this preview');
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
          <AppText variant="title">Menu</AppText>
          <AppText style={styles.headerHint}>
            {totalItems} DISHES · LIVE ON RADIUS
          </AppText>
        </View>
        {businessId ? (
          <IconButton
            icon="add"
            size={40}
            variant="glass"
            accessibilityLabel="Add a section"
            onPress={() => setNewSectionOpen(true)}
          />
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>YOUR KITCHEN</AppText>
          <SerifText size={33} lineHeight={36}>
            Tell people{'\n'}
            <SerifText size={33} italic color={colors.accent}>
              what they get.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Add a dish with its price, photograph and portion size so guests know exactly what is on
            the plate before they arrive.
          </AppText>
        </View>

        {menuLoading ? (
          <View style={styles.section}>
            <Skeleton width={150} height={16} borderRadius={6} />
            <Skeleton height={120} borderRadius={18} />
            <Skeleton height={120} borderRadius={18} />
          </View>
        ) : !businessId ? (
          businessesStatus === 'error' ? (
            <EmptyState
              icon="alert-circle-outline"
              title="Could not load your listing"
              message="Check your connection, then reopen this screen."
            />
          ) : (
            <EmptyState
              icon="storefront-outline"
              title="No live listing"
              message="A published RADIUS listing is needed before a menu can go live."
            />
          )
        ) : sections.length === 0 ? (
          <EmptyState
            icon="restaurant-outline"
            title="No menu yet"
            message="Create a section, then add your first dish with price and portion size."
            actionLabel="Add a section"
            onAction={() => setNewSectionOpen(true)}
          />
        ) : (
          sections.map((section) => (
            <View key={section.id} style={styles.section}>
              <View style={styles.sectionHeader}>
                <AppText style={styles.sectionTitle}>{section.name}</AppText>
                <AppText style={styles.sectionCount}>{section.items.length} dishes</AppText>
              </View>

              <View style={styles.card}>
                {section.items.length === 0 ? (
                  <AppText style={styles.emptySection}>
                    Nothing in this section yet.
                  </AppText>
                ) : (
                  section.items.map((item, index) => {
                    const portion = formatPortion(item);
                    const servings = formatServings(item);
                    return (
                      <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${item.name}`}
                        onPress={() => openEdit(section.id, item)}
                        style={({ pressed }) => [
                          styles.item,
                          index !== section.items.length - 1 && styles.itemBorder,
                          pressed && styles.itemPressed,
                        ]}>
                        {item.image ? (
                          <Image source={item.image} style={styles.itemImage} contentFit="cover" />
                        ) : (
                          <View style={styles.itemImagePlaceholder}>
                            <Ionicons name="restaurant-outline" size={16} color={colors.textMuted} />
                          </View>
                        )}
                        <View style={styles.itemCopy}>
                          <AppText style={styles.itemName} numberOfLines={1}>
                            {item.name}
                          </AppText>
                          {portion ? (
                            <View style={styles.portionRow}>
                              <Ionicons name="resize-outline" size={9} color={colors.accentHot} />
                              <AppText style={styles.portionText}>{portion}</AppText>
                              {servings ? (
                                <AppText style={styles.servingsText}>{servings}</AppText>
                              ) : null}
                            </View>
                          ) : (
                            <AppText style={styles.noPortion}>No portion published</AppText>
                          )}
                        </View>
                        <View style={styles.itemRight}>
                          <AppText style={styles.itemPrice}>{formatCost(item.price)}</AppText>
                          <Ionicons name="create-outline" size={14} color={colors.textMuted} />
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </View>

              <Button
                label="Add a dish"
                icon="add"
                variant="secondary"
                size="sm"
                onPress={() => openNew(section.id)}
                style={styles.addButton}
              />
            </View>
          ))
        )}

        {menuError ? (
          <View style={styles.demoNote}>
            <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
            <AppText style={styles.demoText}>{menuError}</AppText>
            <Button label="Retry" size="sm" variant="secondary" onPress={() => void refresh()} />
          </View>
        ) : null}

        <View style={styles.demoNote}>
          <Ionicons name="cloud-upload-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Menu edits are saved to your RADIUS listing. Portion sizes are only shown when the venue
            publishes one.
          </AppText>
        </View>
      </ScrollView>

      <BottomSheet
        visible={Boolean(draft)}
        onClose={() => setDraft(null)}
        title={draft?.name.trim() ? 'Edit dish' : 'New dish'}
        subtitle="Price, photograph and portion size">
        {draft ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.sheetScroll}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose a dish photo"
              onPress={pickImage}
              style={styles.imagePicker}>
              {draft.image ? (
                <Image source={draft.image} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <View style={styles.imagePickerEmpty}>
                  <Ionicons name="image-outline" size={22} color={colors.accentHot} />
                  <AppText style={styles.imagePickerLabel}>Add a dish photo</AppText>
                </View>
              )}
              {draft.image ? (
                <View style={styles.imagePickerBadge}>
                  <Ionicons name="pencil" size={11} color={colors.ink} />
                  <AppText style={styles.imagePickerBadgeText}>CHANGE</AppText>
                </View>
              ) : null}
            </Pressable>

            <FormField
              label="Dish name"
              value={draft.name}
              onChangeText={(value) => setDraft({ ...draft, name: value })}
              placeholder="e.g. Achari paneer tikka"
            />
            <FormField
              label="Description"
              value={draft.description}
              onChangeText={(value) => setDraft({ ...draft, description: value })}
              placeholder="House pickle, mint chutney"
              multiline
            />
            <FormField
              label="Price"
              value={draft.price}
              onChangeText={(value) => setDraft({ ...draft, price: value.replace(/[^0-9]/g, '') })}
              placeholder="420"
              prefix="₹"
              keyboardType="number-pad"
            />

            <AppText style={styles.sheetLabel}>PORTION SIZE</AppText>
            <View style={styles.portionRowInputs}>
              <View style={styles.quantityField}>
                <FormField
                  label="Quantity"
                  value={draft.quantity}
                  onChangeText={(value) =>
                    setDraft({ ...draft, quantity: value.replace(/[^0-9.]/g, '') })
                  }
                  placeholder="250"
                  keyboardType="decimal-pad"
                />
              </View>
            </View>
            <AppText style={styles.sheetHint}>Unit</AppText>
            <View style={styles.unitWrap}>
              {UNITS.map((unit) => (
                <Chip
                  key={unit.key}
                  label={unit.suffix}
                  size="sm"
                  active={draft.unit === unit.key && !draft.portion.trim()}
                  onPress={() => setDraft({ ...draft, unit: unit.key, portion: '' })}
                />
              ))}
            </View>

            <FormField
              label="Custom portion description"
              value={draft.portion}
              onChangeText={(value) => setDraft({ ...draft, portion: value })}
              placeholder="e.g. 8 inches, or a sharing plank"
              hint="Use this when a measured quantity does not fit. It replaces the quantity and unit."
            />

            <FormField
              label="Number of servings (optional)"
              value={draft.servings}
              onChangeText={(value) =>
                setDraft({ ...draft, servings: value.replace(/[^0-9]/g, '') })
              }
              placeholder="2"
              keyboardType="number-pad"
              hint="Leave empty if the dish is served to one person."
            />

            <Button
              label="Save dish"
              icon="checkmark"
              fullWidth
              loading={saving}
              disabled={saving}
              onPress={() => void save()}
            />
            <Button
              label="Remove dish"
              variant="danger"
              fullWidth
              disabled={saving}
              onPress={() => void remove()}
            />
          </ScrollView>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={newSectionOpen}
        onClose={() => setNewSectionOpen(false)}
        title="New menu section"
        subtitle="For example Small plates, From the grill">
        <View style={styles.sheetScroll}>
          <FormField
            label="Section name"
            value={sectionName}
            onChangeText={setSectionName}
            placeholder="Small plates"
            maxLength={40}
          />
          <Button
            label="Add section"
            icon="checkmark"
            fullWidth
            loading={saving}
            disabled={saving}
            onPress={() => void addSection()}
          />
        </View>
      </BottomSheet>
    </KeyboardAvoidingView>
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
    color: colors.accentHot,
  },
  headerSpacer: {
    width: 40,
  },
  content: {
    paddingTop: 12,
  },
  hero: {
    paddingHorizontal: spacing.lg,
    gap: 6,
  },
  eyebrow: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 1.6,
    color: colors.accentHot,
  },
  lede: {
    marginTop: 6,
    maxWidth: 370,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17.5,
    color: colors.textSecondary,
  },
  section: {
    marginTop: 26,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    gap: 10,
  },
  sectionTitle: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  sectionCount: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  card: {
    marginHorizontal: spacing.lg,
    paddingHorizontal: 13,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 11,
  },
  itemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  itemPressed: {
    opacity: 0.7,
  },
  itemImage: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
  },
  itemImagePlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  itemCopy: {
    flex: 1,
    gap: 3,
  },
  itemName: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.text,
  },
  portionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  portionText: {
    fontFamily: fonts.bold,
    fontSize: 10,
    color: colors.accentHot,
  },
  servingsText: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  noPortion: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.textMuted,
  },
  itemRight: {
    alignItems: 'flex-end',
    gap: 5,
  },
  itemPrice: {
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.text,
  },
  emptySection: {
    paddingVertical: 16,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    color: colors.textMuted,
  },
  addButton: {
    marginHorizontal: spacing.lg,
    alignSelf: 'flex-start',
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
  sheetScroll: {
    gap: 13,
    paddingBottom: 10,
  },
  imagePicker: {
    height: 150,
    borderRadius: radii.lg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  imagePickerEmpty: {
    alignItems: 'center',
    gap: 7,
  },
  imagePickerLabel: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textSecondary,
  },
  imagePickerBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.accentHot,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  imagePickerBadgeText: {
    fontFamily: fonts.extrabold,
    fontSize: 7,
    letterSpacing: 0.7,
    color: colors.ink,
  },
  sheetLabel: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.3,
    color: colors.textMuted,
  },
  sheetHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  portionRowInputs: {
    flexDirection: 'row',
    gap: 10,
  },
  quantityField: {
    flex: 1,
  },
  unitWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
});
