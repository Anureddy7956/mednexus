import { setAudioModeAsync } from 'expo-audio';
import { useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Severity } from '@/data/types';
import type { Lang, TKey } from '@/i18n';
import { api, ApiError } from './api';
import { speak, speakAsync, stopSpeaking, useVoiceInput } from './speech';
import { needsSos } from './triage';
import { isConversationEnd, isEchoOfAssistant, MAX_AUTO_TURNS, rememberSpoken, type SpokenLine } from './voiceLoop';

export type ConvState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'camera';
export type CameraKind = 'STRIP' | 'REPORT' | 'SYMPTOM';
/** AUTO: the Simple-mode camera works out what it sees (SmartCapture). */
export type CameraRequest = CameraKind | 'AUTO';
export type CameraResult = {
  kind: CameraKind | 'XRAY';
  status: 'match' | 'other' | 'unsure' | 'saved';
  medicineId?: string;
  readName?: string;
  reportId?: string;
};

interface VoiceTurnRes {
  reply: string;
  severity: Severity | null;
  openSos: boolean;
  camera: CameraKind | null;
  endConversation: boolean;
  awaitingYesNo: boolean;
}

export function useConversation(lang: Lang, t: (k: TKey) => string) {
  const router = useRouter();
  const focused = useIsFocused();
  const voice = useVoiceInput();

  const [state, setState] = useState<ConvState>('idle');
  const [heard, setHeard] = useState('');
  const [reply, setReply] = useState<{ text: string; severity: Severity | null; awaitingYesNo: boolean } | null>(null);
  const [pendingCamera, setPendingCamera] = useState<CameraRequest | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const spokenRef = useRef<SpokenLine[]>([]);
  const awaitingYesNoRef = useRef(false);
  const focusedRef = useRef(focused);
  const activeRef = useRef(false);
  const loopIdRef = useRef(0);

  useEffect(() => {
    focusedRef.current = focused;
    if (!focused && activeRef.current) {
      loopIdRef.current += 1;
      activeRef.current = false;
      awaitingYesNoRef.current = false;
      stopSpeaking();
      void voice.cancel().then(() => {
        setPendingCamera(null);
        setState('idle');
      });
    }
  }, [focused, voice]);

  useEffect(() => () => {
    loopIdRef.current += 1;
    activeRef.current = false;
    stopSpeaking();
    void voice.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopAll = useCallback(async () => {
    loopIdRef.current += 1;
    activeRef.current = false;
    awaitingYesNoRef.current = false;
    setPendingCamera(null);
    stopSpeaking();
    await voice.cancel();
    setState('idle');
  }, [voice]);

  /**
   * One voice turn on the server, never silent: after 3 s it says "One moment, I am thinking",
   * and when the network fails it says so and tries once more before giving up.
   */
  const askServer = useCallback(
    async (body: Record<string, unknown>, isCurrent: () => boolean): Promise<VoiceTurnRes> => {
      for (let attempt = 0; ; attempt++) {
        const timer = setTimeout(() => {
          if (isCurrent()) speak(t('thinking'), lang);
        }, 3000);
        try {
          return await api.post<VoiceTurnRes>('/v1/voice/turn', { ...body, mode: 'simple' }, 30000);
        } catch (e) {
          const network = e instanceof ApiError && e.status === 0;
          if (!network || attempt >= 1 || !isCurrent()) {
            if (network) await speakAsync(t('networkGaveUp'), lang);
            throw e;
          }
          await speakAsync(t('networkFail'), lang);
          await new Promise((r) => setTimeout(r, 2000));
        } finally {
          clearTimeout(timer);
        }
      }
    },
    [lang, t],
  );

  const runLoop = useCallback(
    async (initialTurn?: { text?: string; cameraResult?: CameraResult }) => {
      const myId = ++loopIdRef.current;
      const isCurrent = () => activeRef.current && loopIdRef.current === myId;
      let autoTurns = 0;
      let pendingTurn = initialTurn;
      try {
        while (isCurrent()) {
          let res: VoiceTurnRes;
          if (pendingTurn) {
            const payload = pendingTurn;
            pendingTurn = undefined;
            setState('thinking');
            res = await askServer(payload, isCurrent);
          } else {
            setState('listening');
            const text = await voice.listen();
            if (!isCurrent()) return;
            if (!text) {
              activeRef.current = false;
              setState('idle');
              return;
            }
            if (isEchoOfAssistant(text, spokenRef.current)) continue;
            setHeard(text);
            if (needsSos(text)) {
              activeRef.current = false;
              setState('idle');
              router.push('/sos');
              return;
            }
            if (!awaitingYesNoRef.current && isConversationEnd(text)) {
              setState('speaking');
              await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
              await speakAsync(t('goodbye'), lang);
              if (!isCurrent()) return;
              activeRef.current = false;
              setState('idle');
              return;
            }
            setState('thinking');
            res = await askServer({ text }, isCurrent);
          }
          if (!isCurrent()) return;

          awaitingYesNoRef.current = res.awaitingYesNo;
          setReply({ text: res.reply, severity: res.severity, awaitingYesNo: res.awaitingYesNo });
          spokenRef.current = rememberSpoken(spokenRef.current, res.reply);
          setState('speaking');
          await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
          const played = await speakAsync(res.reply, lang);
          if (!isCurrent()) return;

          if (res.openSos) {
            activeRef.current = false;
            setState('idle');
            router.push('/sos');
            return;
          }
          if (res.camera) {
            setPendingCamera(res.camera);
            setState('camera');
            return;
          }
          if (res.endConversation || !played || autoTurns >= MAX_AUTO_TURNS || !focusedRef.current) {
            activeRef.current = false;
            setState('idle');
            return;
          }
          autoTurns += 1;
        }
      } catch (e) {
        if (loopIdRef.current === myId) {
          activeRef.current = false;
          await voice.cancel();
          setError(e as Error);
          setState('idle');
        }
      }
    },
    [askServer, lang, router, t, voice],
  );

  const openCamera = useCallback(
    async (kind: CameraRequest) => {
      loopIdRef.current += 1;
      activeRef.current = false;
      awaitingYesNoRef.current = false;
      setError(null);
      stopSpeaking();
      await voice.cancel();
      setPendingCamera(kind);
      setState('camera');
    },
    [voice],
  );

  const onCameraResult = useCallback(
    async (cameraResult: CameraResult) => {
      setPendingCamera(null);
      activeRef.current = true;
      await runLoop({ cameraResult });
    },
    [runLoop],
  );

  const cancelCamera = useCallback(() => {
    loopIdRef.current += 1;
    activeRef.current = false;
    setPendingCamera(null);
    setState('idle');
  }, []);

  const onMicPress = useCallback(async () => {
    setError(null);
    if (state === 'idle' || state === 'camera') {
      setPendingCamera(null);
      awaitingYesNoRef.current = false;
      setReply(null);
      setHeard('');
      activeRef.current = true;
      await runLoop();
    } else if (state === 'listening') {
      await voice.stop();
    } else if (state === 'speaking') {
      stopSpeaking();
      activeRef.current = true;
      await runLoop();
    }
  }, [runLoop, state, voice]);

  const bookFallback = useCallback(async () => {
    setError(null);
    activeRef.current = true;
    await runLoop({ text: 'yes' });
  }, [runLoop]);

  return {
    state,
    heard,
    reply,
    pendingCamera,
    error,
    onMicPress,
    stopAll,
    onCameraResult,
    cancelCamera,
    openCamera,
    bookFallback,
  };
}
