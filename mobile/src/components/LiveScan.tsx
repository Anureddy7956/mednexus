import { CameraView, useCameraPermissions } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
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
  const [capturing, setCapturing] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  const cancelledRef = useRef(false);
  const doneRef = useRef(false);
  const busyRef = useRef(false);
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

  const scanOneFrame = async (): Promise<StripScanRes | null> => {
    if (!cameraRef.current || busyRef.current) return null;
    busyRef.current = true;
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      if (cancelledRef.current || doneRef.current || !photo?.uri) return null;
      const ctx = ImageManipulator.manipulate(photo.uri).resize({ width: 1200 });
      const rendered = await ctx.renderAsync();
      const saved = await rendered.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
      if (cancelledRef.current || doneRef.current) return null;
      if (kind === 'STRIP') {
        return await api.upload<StripScanRes>('/v1/scan/strip', { uri: saved.uri, name: 'frame.jpg', type: 'image/jpeg' });
      }
      const rpt = await api.upload<{ id: string }>('/v1/reports', { uri: saved.uri, name: 'capture.jpg', type: 'image/jpeg' }, { kind });
      finishResult({ kind, status: 'saved', reportId: rpt.id });
      return null;
    } finally {
      busyRef.current = false;
    }
  };

  const captureNow = async () => {
    if (!ready || doneRef.current || capturing) return;
    setCapturing(true);
    try {
      const r = await scanOneFrame();
      if (!r || doneRef.current) return;
      if (r.status === 'match' || r.status === 'other') {
        finishResult({ kind: 'STRIP', ...r });
      } else {
        speak(cbRef.current.t('holdCloser'), cbRef.current.lang);
      }
    } catch {
      // ignore single manual capture error
    } finally {
      setCapturing(false);
    }
  };

  useEffect(() => {
    if (!permission?.granted || !ready) return;

    let running = true;
    const isStopped = () => !running || cancelledRef.current || doneRef.current;

    void (async () => {
      if (kind === 'STRIP') {
        let unreadable = 0;
        let throwStreak = 0;
        for (let frame = 1; frame <= 3; frame++) {
          await sleep(frame === 1 ? 1000 : 1400);
          if (isStopped() || !cameraRef.current) return;
          if (busyRef.current) continue;
          let r: StripScanRes | null;
          try {
            r = await scanOneFrame();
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
          if (!r || isStopped()) continue;
          if (r.status === 'unreadable') {
            unreadable += 1;
            if (unreadable === 2) speak(cbRef.current.t('holdCloser'), cbRef.current.lang);
            if (unreadable === 4) speak(cbRef.current.t('turnSlowly'), cbRef.current.lang);
            continue;
          }
          finishResult({ kind: 'STRIP', ...r });
          return;
        }
        if (!isStopped()) finishResult({ kind: 'STRIP', status: 'unsure' });
      } else {
        try {
          await sleep(2000);
          if (isStopped() || !cameraRef.current) return;
          await scanOneFrame();
        } catch {
          if (!isStopped()) finishCancel();
        }
      }
    })();

    return () => {
      running = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        <Pressable accessibilityRole="button" onPress={() => void captureNow()} style={styles.captureBtn}>
          {capturing ? <ActivityIndicator color={colors.white} /> : <Text style={styles.cancelText}>{t('capture')}</Text>}
        </Pressable>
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
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 40, flexDirection: 'row', justifyContent: 'center', gap: space.md },
  captureBtn: { minWidth: 140, minHeight: 52, borderRadius: radius.pill, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  cancelBtn: { minWidth: 140, minHeight: 52, borderRadius: radius.pill, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  cancelText: { color: colors.white, fontSize: 18, fontWeight: '800' },
});
