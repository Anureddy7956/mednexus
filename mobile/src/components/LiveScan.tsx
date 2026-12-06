import { CameraView, useCameraPermissions } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Lang } from '@/i18n';
import { api } from '@/services/api';
import { speak } from '@/services/speech';
import type { CameraKind, CameraResult } from '@/services/useConversation';
import { useApp } from '@/state/AppContext';
import { colors, radius, space } from '@/theme';

type StripScanRes =
  | { status: 'match'; medicineId: string }
  | { status: 'other'; readName: string }
  | { status: 'unreadable' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function LiveScan({
  kind,
  lang,
  onResult,
  onCancel,
}: {
  kind: CameraKind;
  lang: Lang;
  onResult(r: CameraResult): void;
  onCancel(): void;
}) {
  const { t } = useApp();
  const [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  const cancelledRef = useRef(false);
  const doneRef = useRef(false);
  const cbRef = useRef({ onResult, onCancel, t, lang });
  useEffect(() => {
    cbRef.current = { onResult, onCancel, t, lang };
  });

  const finishResult = (res: CameraResult) => {
    if (doneRef.current) return;
    doneRef.current = true;
    cbRef.current.onResult(res);
  };

  const finishCancel = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    cbRef.current.onCancel();
  };

  useEffect(() => {
    cancelledRef.current = false;
    doneRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (!permission || permission.granted) return;
    if (permission.canAskAgain) {
      void requestPermission().then((res) => {
        if (!res.granted && !cancelledRef.current) {
          speak(cbRef.current.t('needCamera'), cbRef.current.lang);
          finishCancel();
        }
      });
    } else {
      speak(cbRef.current.t('needCamera'), cbRef.current.lang);
      finishCancel();
    }
  }, [permission, requestPermission]);

  useEffect(() => {
    if (!permission?.granted || !ready) return;

    let running = true;
    const isStopped = () => !running || cancelledRef.current || doneRef.current;

    void (async () => {
      if (kind === 'STRIP') {
        let unreadable = 0;
        let throwStreak = 0;
        let previous: StripScanRes | null = null;
        for (let frame = 1; frame <= 8; frame++) {
          await sleep(frame === 1 ? 1000 : 1500);
          if (isStopped() || !cameraRef.current) return;
          let r: StripScanRes;
          try {
            const photo = await cameraRef.current.takePictureAsync({ quality: 0.5, skipProcessing: true });
            if (isStopped() || !photo?.uri) continue;
            const ctx = ImageManipulator.manipulate(photo.uri).resize({ width: 1024 });
            const rendered = await ctx.renderAsync();
            const saved = await rendered.saveAsync({ compress: 0.6, format: SaveFormat.JPEG });
            if (isStopped()) return;
            r = await api.upload<StripScanRes>('/v1/scan/strip', { uri: saved.uri, name: 'frame.jpg', type: 'image/jpeg' });
            throwStreak = 0;
          } catch {
            throwStreak += 1;
            unreadable += 1;
            if (throwStreak >= 3) {
              if (!isStopped()) finishCancel();
              return;
            }
            continue;
          }
          if (isStopped()) return;
          if (r.status === 'unreadable') {
            unreadable += 1;
            if (unreadable === 2) speak(cbRef.current.t('holdCloser'), cbRef.current.lang);
            if (unreadable === 4) speak(cbRef.current.t('turnSlowly'), cbRef.current.lang);
            continue;
          }
          if (
            previous &&
            previous.status === r.status &&
            ((r.status === 'match' && previous.status === 'match' && previous.medicineId === r.medicineId) ||
              (r.status === 'other' && previous.status === 'other' && previous.readName === r.readName))
          ) {
            finishResult({ kind: 'STRIP', ...r });
            return;
          }
          previous = r;
        }
        if (!isStopped()) finishResult({ kind: 'STRIP', status: 'unsure' });
      } else {
        try {
          await sleep(2000);
          if (isStopped() || !cameraRef.current) return;
          const photo = await cameraRef.current.takePictureAsync({ quality: 0.7 });
          if (isStopped() || !photo?.uri) return;
          const rpt = await api.upload<{ id: string }>('/v1/reports', { uri: photo.uri, name: 'capture.jpg', type: 'image/jpeg' }, { kind });
          if (!isStopped()) finishResult({ kind, status: 'saved', reportId: rpt.id });
        } catch {
          if (!isStopped()) finishCancel();
        }
      }
    })();

    return () => {
      running = false;
    };
  }, [kind, permission?.granted, ready]);

  if (!permission?.granted) return null;

  return (
    <View style={styles.overlay}>
      <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" onCameraReady={() => setReady(true)} />
      <View style={styles.guideWrap} pointerEvents="none">
        <Text style={styles.hint}>{t('scanHint')}</Text>
        <View style={styles.guide} />
      </View>
      <View style={styles.bottom}>
        <Pressable accessibilityRole="button" onPress={finishCancel} style={styles.cancelBtn}>
          <Text style={styles.cancelText}>{t('cancel')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, backgroundColor: '#000' },
  guideWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  hint: { color: colors.white, fontSize: 20, fontWeight: '700', marginBottom: space.md, textAlign: 'center', paddingHorizontal: space.md },
  guide: { width: '78%', height: 220, borderWidth: 3, borderColor: colors.white, borderRadius: radius.lg },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 40, alignItems: 'center' },
  cancelBtn: { minWidth: 160, minHeight: 52, borderRadius: radius.pill, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  cancelText: { color: colors.white, fontSize: 18, fontWeight: '800' },
});
