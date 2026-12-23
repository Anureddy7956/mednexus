import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { ErrorBanner } from '@/components/feedback';
import { LanguagePicker } from '@/components/LanguagePicker';
import { Screen } from '@/components/Screen';
import { Button, Card, IconBadge, Pill, Row, SectionLabel, tap, type IconName } from '@/components/ui';
import type { CaptureKind, Report } from '@/data/types';
import { useApi } from '@/hooks/useApi';
import { api, imageSource, qs } from '@/services/api';
import { setUpdateBusy } from '@/services/appUpdate';
import { formatDay } from '@/services/format';
import { speak } from '@/services/speech';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, type } from '@/theme';

const KINDS: { kind: CaptureKind; label: string; icon: IconName; help: string }[] = [
  { kind: 'REPORT', label: 'Report', icon: 'document-text-outline', help: 'Values read & checked' },
  { kind: 'STRIP', label: 'Strip', icon: 'medical-outline', help: 'Strip: “Is this my tablet?”' },
  { kind: 'XRAY', label: 'X-ray', icon: 'scan-outline', help: 'X-ray: image to doctor' },
  { kind: 'SYMPTOM', label: 'Symptom', icon: 'bandage-outline', help: 'Swelling, rash: to doctor' },
];

/** Smart Camera — one button for reports, strips, X-rays and symptoms. Never diagnoses from images. */
export default function SmartCamera() {
  const { lang, t } = useApp();
  const { patientId } = useLocalSearchParams<{ patientId?: string }>();
  const reports = useApi<Report[]>(`/v1/reports${qs({ patientId })}`);
  const [kind, setKind] = useState<CaptureKind>('REPORT');
  const [uri, setUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const focused = useIsFocused();

  // No update reload while the camera screen is open.
  useEffect(() => {
    setUpdateBusy('camera', focused);
    return () => setUpdateBusy('camera', false);
  }, [focused]);
  const [result, setResult] = useState<Report | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const capture = async (fromLibrary = false) => {
    tap();
    setError(null);
    let picked: ImagePicker.ImagePickerResult;
    if (!fromLibrary) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return capture(true);
      picked = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    } else {
      picked = await ImagePicker.launchImageLibraryAsync({ quality: 0.7, mediaTypes: ['images'] });
    }
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset) return;
    setUri(asset.uri);
    setBusy(true);
    setResult(null);
    try {
      const fields: Record<string, string> = { kind };
      if (patientId) fields.patientId = patientId;
      const r = await api.upload<Report>('/v1/reports', { uri: asset.uri, name: 'capture.jpg', type: asset.mimeType ?? 'image/jpeg' }, fields);
      setResult(r);
      speak(`${r.title}. ${r.note}`, lang);
      reports.refresh();
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };

  const abnormal = result?.values.some((v) => v.abnormal) ?? false;

  return (
    <Screen header={<><Text style={type.h2}>Smart Camera</Text><LanguagePicker /></>}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${t('show')}: open camera`} onPress={() => capture()} style={styles.viewfinder}>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <View style={styles.placeholder}>
            <Ionicons name="camera" size={56} color="#9FB3AE" />
            <Text style={styles.vfText}>Tap to show anything</Text>
          </View>
        )}
        <View style={styles.live}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>{uri ? 'CAPTURED' : 'READY'}</Text>
        </View>
        {result && (
          <View style={styles.detected}>
            <Text style={styles.detectedText}>✓ {result.title}</Text>
          </View>
        )}
        {busy && (
          <View style={styles.busy}>
            <ActivityIndicator color={colors.white} size="large" />
            <Text style={styles.vfText}>Uploading and reading…</Text>
          </View>
        )}
      </Pressable>

      <Row style={{ flexWrap: 'wrap' }}>
        {KINDS.map((k) => {
          const active = k.kind === kind;
          return (
            <Pressable
              key={k.kind}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => setKind(k.kind)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Ionicons name={k.icon} size={16} color={active ? colors.primary : colors.textMuted} />
              <Text style={[styles.chipText, active && { color: colors.primary }]}>{k.label}</Text>
            </Pressable>
          );
        })}
      </Row>

      <Row gap={space.md}>
        <Button label="Capture" icon="camera" size="lg" onPress={() => capture()} style={{ flex: 2 }} />
        <Button label="Gallery" icon="images-outline" variant="soft" size="lg" onPress={() => capture(true)} style={{ flex: 1 }} />
      </Row>

      <ErrorBanner error={error} />

      {result && (
        <Card tone={abnormal ? 'danger' : 'success'}>
          <Text style={[type.label, { color: abnormal ? colors.danger : colors.success }]}>{result.title}</Text>
          <Text style={[type.body, { marginTop: 4 }]}>{result.note}</Text>
          {result.values.length > 0 && (
            <View style={{ marginTop: space.md, gap: 6 }}>
              {result.values.map((v) => (
                <Row key={v.id} style={styles.valueRow}>
                  <Text style={[type.body, { flex: 1 }]}>{v.name}</Text>
                  <Text style={[type.body, { fontWeight: '800', color: v.abnormal ? colors.danger : colors.text }]}>{v.value} {v.unit}</Text>
                  {v.abnormal && <Pill text={v.value > v.refHigh ? 'high' : 'low'} tone="danger" />}
                </Row>
              ))}
            </View>
          )}
          <Row gap={6} style={{ marginTop: space.md }}>
            <Ionicons name="shield-checkmark" size={16} color={colors.primary} />
            <Text style={[type.small, { flex: 1 }]}>Your family doctor reviews this. AI never diagnoses from images.</Text>
          </Row>
        </Card>
      )}

      <SectionLabel>Recent captures</SectionLabel>
      <ErrorBanner error={reports.error} onRetry={reports.refresh} />
      {reports.data?.length === 0 && <Text style={type.small}>Nothing yet. Your reports are stored securely and shared only with consent.</Text>}
      {reports.data?.slice(0, 8).map((r) => (
        <Card key={r.id} style={styles.reportRow}>
          <Image source={imageSource(r.imageUrl)} style={styles.thumb} />
          <View style={{ flex: 1 }}>
            <Text style={type.h3} numberOfLines={1}>{r.title}</Text>
            <Text style={type.small} numberOfLines={2}>{formatDay(r.createdAt)} · {r.note}</Text>
          </View>
          {r.reviewed ? <Pill text="reviewed" tone="success" /> : <Pill text="with doctor" tone="warning" />}
        </Card>
      ))}

      <SectionLabel>Same button also handles</SectionLabel>
      <View style={styles.grid}>
        {KINDS.filter((k) => k.kind !== 'REPORT').map((k) => (
          <Card key={k.kind} style={styles.gridItem}>
            <IconBadge icon={k.icon} tone="warning" size={36} />
            <Text style={[type.small, { textAlign: 'center', color: colors.text }]}>{k.help}</Text>
          </Card>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  viewfinder: { height: 240, borderRadius: radius.xl, backgroundColor: '#1D2B28', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  placeholder: { alignItems: 'center', gap: space.sm },
  vfText: { color: '#CFE0DC', fontSize: 15, fontWeight: '600' },
  live: {
    position: 'absolute', top: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: colors.danger, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 3,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.white },
  liveText: { color: colors.white, fontWeight: '800', fontSize: 11 },
  detected: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(15,118,110,0.92)', padding: 8, alignItems: 'center' },
  detectedText: { color: colors.white, fontWeight: '700' },
  busy: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 40, paddingHorizontal: 14,
    borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white,
  },
  chipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  chipText: { fontWeight: '700', color: colors.textMuted },
  valueRow: { backgroundColor: 'rgba(255,255,255,0.7)', borderRadius: radius.sm, paddingHorizontal: 10, minHeight: 40 },
  reportRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  thumb: { width: 52, height: 52, borderRadius: radius.sm, backgroundColor: '#E4E8EE' },
  grid: { flexDirection: 'row', gap: space.sm },
  gridItem: { flex: 1, alignItems: 'center', gap: space.sm, padding: space.md },
});
