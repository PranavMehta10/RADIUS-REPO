import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SerifText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { useToast } from '@/components/ui/Toast';
import { validateTicket } from '@/lib/eventApi';
import { scanResultCopy, type ScanResult } from '@/lib/eventModel';
import { useRequireAuth } from '@/lib/useRequireAuth';
import { colors, fonts, radii, spacing } from '@/theme';

interface ScanEntry {
  id: string;
  code: string;
  result: ScanResult;
  at: string;
}

export default function ScanTicketScreen() {
  const { businessId } = useLocalSearchParams<{ businessId?: string }>();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { ready } = useRequireAuth('/business/scan');
  const [permission, requestPermission] = useCameraPermissions();

  const [scanning, setScanning] = useState(true);
  const [busy, setBusy] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [current, setCurrent] = useState<ScanEntry | null>(null);
  const [history, setHistory] = useState<ScanEntry[]>([]);
  const locked = useRef(false);

  const submit = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code || locked.current) return;
      locked.current = true;
      setBusy(true);
      setScanning(false);
      try {
        const result = await validateTicket(code);
        const entry: ScanEntry = {
          id: `${Date.now()}`,
          code: result.ticketCode ?? code,
          result,
          at: new Date().toISOString(),
        };
        setCurrent(entry);
        setHistory((rows) => [entry, ...rows].slice(0, 12));
        if (result.result === 'accepted') showToast('Ticket admitted', 'success');
      } catch (scanError) {
        const message = scanError instanceof Error ? scanError.message : 'Scan failed';
        setCurrent({
          id: `${Date.now()}`,
          code,
          result: { result: 'invalid' },
          at: new Date().toISOString(),
        });
        showToast(message);
        if (/team can scan|Not found|permission/i.test(message)) {
          setCurrent({
            id: `${Date.now()}`,
            code,
            result: { result: 'invalid', eventTitle: message },
            at: new Date().toISOString(),
          });
        }
      } finally {
        setBusy(false);
        setManualCode('');
      }
    },
    [showToast],
  );

  const next = () => {
    locked.current = false;
    setCurrent(null);
    setScanning(true);
  };

  if (!ready) return null;

  const copy = current ? scanResultCopy(current.result.result) : null;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton
          icon="arrow-back"
          size={40}
          variant="dark"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
        />
        <View style={styles.headerCopy}>
          <AppText variant="title">Scan tickets</AppText>
          <AppText style={styles.headerHint}>ADMISSION</AppText>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <AppText style={styles.eyebrow}>AT THE DOOR</AppText>
          <SerifText size={30} lineHeight={32}>
            One scan,{'\n'}
            <SerifText size={30} italic color={colors.accent}>
              one entry.
            </SerifText>
          </SerifText>
          <AppText style={styles.lede}>
            Each QR code is checked by RADIUS and can be admitted once. Duplicate, unpaid or
            forged codes are refused and logged.
          </AppText>
        </View>

        {current && copy ? (
          <View
            style={[
              styles.resultCard,
              copy.good ? styles.resultGood : styles.resultBad,
            ]}>
            <Ionicons
              name={copy.good ? 'checkmark-circle' : 'alert-circle'}
              size={26}
              color={copy.good ? colors.accent : colors.danger}
            />
            <View style={styles.resultCopy}>
              <AppText style={styles.resultTitle}>{copy.title}</AppText>
              <AppText style={styles.resultMessage}>{copy.message}</AppText>
              {current.result.eventTitle ? (
                <AppText style={styles.resultMeta}>{current.result.eventTitle}</AppText>
              ) : null}
              {current.result.ticketType ? (
                <AppText style={styles.resultMeta}>
                  {current.result.ticketType}
                  {current.result.attendeeName ? ` · ${current.result.attendeeName}` : ''}
                </AppText>
              ) : null}
              {current.result.usedAt ? (
                <AppText style={styles.resultMeta}>
                  Already used {new Date(current.result.usedAt).toLocaleString('en-IN')}
                </AppText>
              ) : null}
              <AppText style={styles.resultCode}>{current.code}</AppText>
            </View>
          </View>
        ) : null}

        {current ? (
          <Button label="Scan the next ticket" icon="scan-outline" fullWidth onPress={next} />
        ) : null}

        {!current ? (
          <View style={styles.cameraWrap}>
            {Platform.OS === 'web' ? (
              <View style={styles.cameraFallback}>
                <Ionicons name="camera-outline" size={24} color={colors.textMuted} />
                <AppText style={styles.cameraHint}>
                  Camera scanning runs in the RADIUS app. Enter the code below on web.
                </AppText>
              </View>
            ) : !permission ? (
              <View style={styles.cameraFallback}>
                <AppText style={styles.cameraHint}>Checking camera permission…</AppText>
              </View>
            ) : !permission.granted ? (
              <View style={styles.cameraFallback}>
                <Ionicons name="camera-outline" size={24} color={colors.textMuted} />
                <AppText style={styles.cameraHint}>
                  Camera access is needed to scan ticket QR codes.
                </AppText>
                <Button label="Allow camera" size="sm" onPress={() => void requestPermission()} />
              </View>
            ) : (
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={scanning ? (result) => void submit(result.data) : undefined}
              />
            )}
            {!current && permission?.granted && Platform.OS !== 'web' ? (
              <View pointerEvents="none" style={styles.reticle} />
            ) : null}
          </View>
        ) : null}

        <View style={styles.manualCard}>
          <AppText style={styles.cardEyebrow}>MANUAL ENTRY</AppText>
          <FormField
            label="Ticket code"
            placeholder="RDS-XXXXXXXXXXXX"
            value={manualCode}
            onChangeText={setManualCode}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={80}
          />
          <Button
            label={busy ? 'Checking…' : 'Validate ticket'}
            icon="shield-checkmark-outline"
            fullWidth
            loading={busy}
            disabled={busy || manualCode.trim().length < 8}
            onPress={() => void submit(manualCode)}
          />
          {businessId ? (
            <AppText style={styles.fine}>
              Signed in as event staff for this business. Scans are recorded with your account.
            </AppText>
          ) : null}
        </View>

        {history.length > 0 ? (
          <View style={styles.manualCard}>
            <AppText style={styles.cardEyebrow}>RECENT SCANS</AppText>
            {history.map((entry) => {
              const entryCopy = scanResultCopy(entry.result.result);
              return (
                <View key={entry.id} style={styles.historyRow}>
                  <Ionicons
                    name={entryCopy.good ? 'checkmark-circle' : 'close-circle'}
                    size={14}
                    color={entryCopy.good ? colors.accent : colors.danger}
                  />
                  <AppText style={styles.historyCode} numberOfLines={1}>
                    {entry.code}
                  </AppText>
                  <AppText style={styles.historyResult}>{entryCopy.title}</AppText>
                </View>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: 8,
  },
  headerCopy: { alignItems: 'center', gap: 2 },
  headerHint: { fontFamily: fonts.bold, fontSize: 8, letterSpacing: 1.1, color: colors.accent },
  headerSpacer: { width: 40 },
  content: { paddingHorizontal: spacing.lg, paddingTop: 8, gap: 14 },
  hero: { gap: 6 },
  eyebrow: { fontFamily: fonts.bold, fontSize: 9, letterSpacing: 1.6, color: colors.accent },
  lede: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, color: colors.textSecondary },
  resultCard: {
    flexDirection: 'row',
    gap: 12,
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
  },
  resultGood: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
  resultBad: { borderColor: 'rgba(255,107,107,0.32)', backgroundColor: colors.dangerSoft },
  resultCopy: { flex: 1, gap: 3 },
  resultTitle: { fontFamily: fonts.bold, fontSize: 14, color: colors.text },
  resultMessage: { fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 16, color: colors.textSecondary },
  resultMeta: { fontFamily: fonts.medium, fontSize: 10.5, color: colors.text },
  resultCode: { fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1, color: colors.textMuted, marginTop: 2 },
  cameraWrap: {
    height: 300,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraFallback: { alignItems: 'center', gap: 10, padding: spacing.lg },
  cameraHint: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: colors.textMuted,
    textAlign: 'center',
    maxWidth: 280,
  },
  reticle: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.65)',
  },
  manualCard: {
    gap: 10,
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardEyebrow: { fontFamily: fonts.bold, fontSize: 8.5, letterSpacing: 1.4, color: colors.textMuted },
  fine: { fontFamily: fonts.regular, fontSize: 10, lineHeight: 14, color: colors.textMuted },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  historyCode: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
    letterSpacing: 0.6,
  },
  historyResult: { fontFamily: fonts.medium, fontSize: 10, color: colors.textMuted },
});
