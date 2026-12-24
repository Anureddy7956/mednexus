import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useRef, useState } from 'react';
import * as TextExtractor from 'expo-text-extractor';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Lang } from '@/i18n';
import { api } from '@/services/api';
import { detectCapture, nextScanStep, type AutoScanRes, type ScanTally } from '@/services/capture';
import { speak, stopSpeaking } from '@/services/speech';
import type { CameraKind, CameraResult } from '@/services/useConversation';
import { useApp } from '@/state/AppContext';
import { colors, space } from '@/theme';

const FRAME_EVERY_MS = 1500;
const CLOSE_AFTER_MS = 20000;
type StripRes = { status: 'match'; medicineId: string } | { status: 'other'; readName: string } | { status: 'unreadable' };

/** Reads the text in a photo on the phone (ML Kit). null when this phone can't. */
async function readOnPhone(uri: string): Promise<string | null> {
  if (!TextExtractor.isSupported) return null;
  try {
    return (await within(5000, TextExtractor.extractTextFromImage(uri))).join('\n');
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A camera or network call that hangs must not keep the camera open. */
function within<T>(ms: number, p: Promise<T>): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
}

/**
 * The Simple-mode camera (PRODUCT-DESIGN §2): it works out what it sees from the text on each
 * frame (strip, report, X-ray, or a photo of where it hurts), unless she already said what it is
 * (`hint`). It closes by itself when done or after 20 s, and has one huge close button.
 * It never says "yes" when unsure: an unreadable strip comes back as "unsure".
 */
export function SmartCapture({
  hint,
  lang,
  onResult,
  onCancel,
}: {
  hint?: CameraKind;
  lang: Lang;
  onResult(r: CameraResult): void;
  onCancel(): void;
}) {
  const { t } = useApp();
  const [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const [working, setWorking] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  const doneRef = useRef(false);
  const cbRef = useRef({ onResult, onCancel, t, lang });
  useEffect(() => {
    cbRef.current = { onResult, onCancel, t, lang };
  });

  const finish = (r: CameraResult | null) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (r) cbRef.current.onResult(r);
    else cbRef.current.onCancel();
  };

  useEffect(
    () => () => {
      doneRef.current = true;
    },
    [],
  );

  useEffect(() => {
    if (!permission || permission.granted) return;
    const refuse = () => {
      speak(cbRef.current.t('needCamera'), cbRef.current.lang);
      finish(null);
    };
    if (permission.canAskAgain) void requestPermission().then((res) => !res.granted && refuse());
    else refuse();
  }, [permission, requestPermission]);

  useEffect(() => {
    if (!permission?.granted || !ready) return;
    const say = (k: Parameters<typeof t>[0]) => speak(cbRef.current.t(k), cbRef.current.lang);
    say(hint === 'REPORT' ? 'holdFlat' : 'cameraHint');
    const deadline = Date.now() + CLOSE_AFTER_MS;
    // Hard limit: closes after 20 s even if a frame is still being read.
    const closeTimer = setTimeout(() => {
      stopSpeaking();
      finish(hint === 'STRIP' ? { kind: 'STRIP', status: 'unsure' } : null);
    }, CLOSE_AFTER_MS);
    let tally: ScanTally = { frames: 0, unreadable: 0, nothing: 0, failures: 0 };

    void (async () => {
      await sleep(1200);
      while (!doneRef.current && Date.now() < deadline) {
        let res: AutoScanRes | 'error';
        let file: { uri: string; name: string; type: string } | null = null;
        let text: string | undefined;
        try {
          setWorking(true);
          const camera = cameraRef.current;
          if (!camera) break;
          const photo = await within(6000, camera.takePictureAsync({ quality: 0.7 }));
          if (!photo?.uri || doneRef.current) break;
          const saved = await (await ImageManipulator.manipulate(photo.uri).resize({ width: 1200 }).renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
          file = { uri: saved.uri, name: 'capture.jpg', type: 'image/jpeg' };
          const read = await readOnPhone(saved.uri);
          if (read === null) {
            // No on-device OCR on this phone: the server reads the image.
            res = await within(15000, api.upload<AutoScanRes>('/v1/scan/auto', file, hint ? { hint } : {}));
          } else {
            text = read;
            const kind = detectCapture({ text }, hint);
            if (kind !== 'STRIP') res = { kind } as AutoScanRes;
            else if (!text.trim()) res = { kind: 'STRIP', status: 'unreadable' };
            else res = { kind: 'STRIP', ...(await within(10000, api.post<StripRes>('/v1/scan/strip-text', { text }))) } as AutoScanRes;
          }
        } catch {
          res = 'error';
        } finally {
          setWorking(false);
        }
        if (doneRef.current) return;

        const step = nextScanStep(res, tally, hint);
        tally = step.tally;
        if (step.say) say(step.say);
        if (step.action === 'strip') return finish(step.result);
        if (step.action === 'save' && file) {
          try {
            setWorking(true);
            const rpt = await within(20000, api.upload<{ id: string }>('/v1/reports', file, text?.trim() ? { kind: step.kind, text } : { kind: step.kind }));
            if (doneRef.current) return;
            stopSpeaking();
            say('gotIt');
            return finish({ kind: step.kind, status: 'saved', reportId: rpt.id });
          } catch {
            say('networkFail');
          } finally {
            setWorking(false);
          }
        }
        if (step.action === 'giveUp') {
          return finish(step.result);
        }
        await sleep(FRAME_EVERY_MS);
      }
      // 20 seconds without a clear answer: an expected strip is "unsure"; otherwise just close.
      if (!doneRef.current) finish(hint === 'STRIP' ? { kind: 'STRIP', status: 'unsure' } : null);
    })();
    return () => clearTimeout(closeTimer);
    // Runs once the camera is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permission?.granted, ready]);

  if (!permission?.granted) return null;

  return (
    <View style={styles.overlay}>
      <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" onCameraReady={() => setReady(true)} />
      <View style={styles.frame} pointerEvents="none" />
      {working && <ActivityIndicator color={colors.white} size="large" style={styles.spinner} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('closeCamera')}
        onPress={() => {
          stopSpeaking();
          finish(null);
        }}
        style={({ pressed }) => [styles.close, pressed && { opacity: 0.85 }]}
      >
        <Ionicons name="close" size={56} color={colors.white} />
        <Text style={styles.closeText}>{t('closeCamera')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, backgroundColor: '#000' },
  frame: { position: 'absolute', top: '18%', left: '8%', right: '8%', bottom: '30%', borderWidth: 4, borderColor: 'rgba(255,255,255,0.9)', borderRadius: 24 },
  spinner: { position: 'absolute', top: space.xxl * 2, alignSelf: 'center' },
  close: {
    position: 'absolute', left: space.xl, right: space.xl, bottom: 48, minHeight: 110, borderRadius: 32,
    backgroundColor: colors.danger, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md,
  },
  closeText: { color: colors.white, fontSize: 30, fontWeight: '900' },
});
