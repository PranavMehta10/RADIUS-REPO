import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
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
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';
import type { Offer } from '@/types';

const BADGES = ['20% OFF', 'RADIUS EXCLUSIVE', 'NEW', 'WEEKEND', 'DEMO OFFER'];
const VALIDITY = ['This week', 'This month', 'Ongoing'];

export default function NewOfferScreen() {
  const insets = useSafeAreaInsets();
  // Publishing an offer is a venue owner action; require a session.
  const { ready } = useRequireAuth('/business/new-offer');
  const { businessAccount, updateBusinessAccount, haptic } = useApp();
  const { showToast } = useToast();

  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [badge, setBadge] = useState(BADGES[0]);
  const [validity, setValidity] = useState(VALIDITY[1]);
  const [publishing, setPublishing] = useState(false);

  const existing = businessAccount.offers ?? [];
  const canPublish = title.trim().length >= 4 && detail.trim().length >= 10;

  const publish = () => {
    if (!canPublish) {
      showToast('Add a title and a little more detail first');
      return;
    }
    setPublishing(true);
    setTimeout(() => {
      const offer: Offer = {
        id: `offer-${Date.now()}`,
        title: title.trim(),
        detail: `${detail.trim()} · ${validity}`,
        badge,
      };
      updateBusinessAccount({ offers: [offer, ...existing] });
      haptic('success');
      setPublishing(false);
      showToast('Demo offer published to your profile', 'success');
      router.back();
    }, 700);
  };

  const removeOffer = (offer: Offer) => {
    updateBusinessAccount({
      offers: existing.filter((item) => item.id !== offer.id),
    });
    haptic();
    showToast('Offer removed from this device');
  };

  if (!ready) return null;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton
          icon="close"
          size={40}
          variant="dark"
          accessibilityLabel="Close new offer"
          onPress={() => router.back()}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">New offer</AppText>
          <AppText style={styles.headerHint}>DEMO · STORED ON DEVICE</AppText>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: 128 + insets.bottom }]}>
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>GIVE THEM A REASON</AppText>
          <SerifText size={33} lineHeight={36}>
            A small invitation{'\n'}
            <SerifText size={33} italic color={colors.accent}>
              to come in.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Offers appear on your public profile and can be surfaced on discovery cards. This is a
            demonstration — no guest will receive the offer.
          </AppText>
        </View>

        {existing.length > 0 ? (
          <View style={styles.liveSection}>
            <AppText style={styles.liveLabel}>LIVE ON YOUR PROFILE</AppText>
            <View style={styles.liveList}>
              {existing.map((offer) => (
                <View key={offer.id} style={styles.liveRow}>
                  <View style={styles.liveIcon}>
                    <Ionicons name="pricetag" size={13} color={colors.accent} />
                  </View>
                  <View style={styles.liveCopy}>
                    <AppText style={styles.liveTitle} numberOfLines={1}>
                      {offer.title}
                    </AppText>
                    <AppText style={styles.liveMeta} numberOfLines={1}>
                      {offer.badge ?? 'OFFER'}
                    </AppText>
                  </View>
                  <Pressable
                    onPress={() => removeOffer(offer)}
                    hitSlop={8}
                    style={styles.removeButton}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${offer.title}`}>
                    <Ionicons name="trash-outline" size={14} color={colors.danger} />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <View style={styles.labelRow}>
            <AppText style={styles.blockLabel}>Offer headline</AppText>
            <AppText style={styles.charCount}>{title.length}/48</AppText>
          </View>
          <FormField
            value={title}
            onChangeText={(value) => setTitle(value.slice(0, 48))}
            placeholder="e.g. 20% off the à la carte menu"
            hint="Keep it short enough to read on a card."
          />
        </View>

        <View style={styles.section}>
          <View style={styles.labelRow}>
            <AppText style={styles.blockLabel}>Terms & detail</AppText>
            <AppText style={styles.charCount}>{detail.length}/160</AppText>
          </View>
          <FormField
            value={detail}
            onChangeText={(value) => setDetail(value.slice(0, 160))}
            placeholder="When it applies, what is included and any conditions."
            multiline
            hint={`Preview: ${detail.trim() || 'your terms'} · ${validity}`}
          />
        </View>

        <View style={styles.section}>
          <AppText style={styles.blockLabel}>Badge</AppText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}>
            {BADGES.map((option) => (
              <Chip
                key={option}
                label={option}
                size="sm"
                active={badge === option}
                onPress={() => setBadge(option)}
              />
            ))}
          </ScrollView>
          <AppText style={styles.fieldHint}>
            The badge sits above your offer on the public profile.
          </AppText>
        </View>

        <View style={styles.section}>
          <AppText style={styles.blockLabel}>Validity</AppText>
          <View style={styles.validityRow}>
            {VALIDITY.map((option) => (
              <Pressable
                key={option}
                onPress={() => setValidity(option)}
                accessibilityRole="radio"
                accessibilityState={{ selected: validity === option }}
                style={[styles.validityChip, validity === option && styles.validityChipActive]}>
                <View style={[styles.radio, validity === option && styles.radioActive]}>
                  {validity === option ? <View style={styles.radioDot} /> : null}
                </View>
                <AppText
                  style={[styles.validityText, validity === option && { color: colors.text }]}>
                  {option}
                </AppText>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.previewSection}>
          <AppText style={styles.previewLabel}>PREVIEW</AppText>
          <View style={styles.previewCard}>
            <View style={styles.previewIcon}>
              <Ionicons name="pricetag" size={17} color={colors.white} />
            </View>
            <View style={styles.previewCopy}>
              <AppText style={styles.previewBadge}>
                {(badge || 'OFFER').toUpperCase()} · RADIUS EXCLUSIVE
              </AppText>
              <AppText style={styles.previewTitle}>
                {title.trim() || 'Your offer headline'}
              </AppText>
              <AppText style={styles.previewDetail}>
                {(detail.trim() || 'Your offer terms will appear here.') + ` · ${validity}`}
              </AppText>
            </View>
            <Ionicons name="arrow-forward" size={16} color={colors.accent} />
          </View>
        </View>

        <View style={styles.demoNote}>
          <Ionicons name="flask-outline" size={14} color={colors.textMuted} />
          <AppText style={styles.demoText}>
            Offers are demonstration content. They are stored locally, can be removed here and do not
            create a real promotion, discount or redemption code.
          </AppText>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <Button
          label="Publish demo offer"
          icon="checkmark"
          fullWidth
          loading={publishing}
          disabled={!canPublish}
          onPress={publish}
        />
      </View>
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
  liveSection: {
    marginTop: 24,
    gap: 9,
  },
  liveLabel: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.2,
    color: colors.textMuted,
  },
  liveList: {
    gap: 7,
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  liveIcon: {
    width: 31,
    height: 31,
    borderRadius: 10,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveCopy: {
    flex: 1,
    gap: 1,
  },
  liveTitle: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.text,
  },
  liveMeta: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.textMuted,
  },
  removeButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.dangerSoft,
  },
  section: {
    marginTop: 24,
    gap: 9,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  blockLabel: {
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  charCount: {
    fontFamily: fonts.medium,
    fontSize: 8,
    color: colors.textMuted,
  },
  chipRow: {
    gap: 7,
  },
  fieldHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.textMuted,
  },
  validityRow: {
    gap: 7,
  },
  validityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
  },
  validityChipActive: {
    borderColor: 'rgba(208,0,50,0.32)',
    backgroundColor: colors.accentFaint,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: {
    borderColor: colors.accent,
  },
  radioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  validityText: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  previewSection: {
    marginTop: 26,
    gap: 9,
  },
  previewLabel: {
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 1.2,
    color: colors.textMuted,
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(208,0,50,0.22)',
    backgroundColor: colors.accentFaint,
  },
  previewIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCopy: {
    flex: 1,
    gap: 2,
  },
  previewBadge: {
    fontFamily: fonts.bold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  previewTitle: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.text,
  },
  previewDetail: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.textMuted,
  },
  demoNote: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 24,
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
