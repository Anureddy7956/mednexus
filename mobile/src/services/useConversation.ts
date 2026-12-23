import { setAudioModeAsync } from 'expo-audio';
import { useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Severity } from '@/data/types';
import type { Lang, TKey } from '@/i18n';
import { api } from './api';
import { setUpdateBusy } from './appUpdate';
import { speakAsync, stopSpeaking, useVoiceInput } from './speech';
import { isConversationEnd, isEchoOfAssistant, MAX_AUTO_TURNS, rememberSpoken, type SpokenLine } from './voiceLoop';

export type ConvState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'camera';
export type CameraKind = 'STRIP' | 'REPORT' | 'SYMPTOM';
export type CameraResult = {
  kind: CameraKind;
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
  const [pendingCamera, setPendingCamera] = useState<CameraKind | null>(null);
  const [error, setError] = useState<Error | null>(null);

  // No over-the-air update reload while listening, thinking, speaking or using the camera.
  useEffect(() => {
    setUpdateBusy('conversation', state !== 'idle');
    return () => setUpdateBusy('conversation', false);
  }, [state]);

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
            res = await api.post<VoiceTurnRes>('/v1/voice/turn', { ...payload, mode: 'simple' });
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
            res = await api.post<VoiceTurnRes>('/v1/voice/turn', { text, mode: 'simple' }, 30000);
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
    [lang, router, t, voice],
  );

  const openCamera = useCallback(
    async (kind: CameraKind) => {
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
