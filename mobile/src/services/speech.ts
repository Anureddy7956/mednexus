import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { speechTagFor, type Lang } from '@/i18n';
import { api, ApiError } from './api';
import { createVad, LISTEN } from './voiceLoop';
import { bestVoice } from './voices';

/** Text-to-speech in the user's language (runs on the phone, works offline). */
export function speak(text: string, lang: Lang) {
  Speech.stop();
  const tag = speechTagFor(lang);
  void (async () => {
    const voice = await bestVoice(tag);
    Speech.speak(text, { language: tag, voice, rate: 1.0, pitch: 1.0 });
  })();
}

export function speakAsync(text: string, lang: Lang): Promise<boolean> {
  return new Promise((resolve) => {
    Speech.stop();
    const tag = speechTagFor(lang);
    void (async () => {
      const voice = await bestVoice(tag);
      Speech.speak(text, {
        language: tag,
        voice,
        rate: 1.0,
        pitch: 1.0,
        onDone: () => resolve(true),
        onStopped: () => resolve(false),
        onError: () => resolve(false),
      });
    })();
  });
}

export const stopSpeaking = () => Speech.stop();

type PendingListen = {
  resolve: (text: string) => void;
  reject: (err: unknown) => void;
  vad: ReturnType<typeof createVad>;
  timer: ReturnType<typeof setInterval>;
};

/**
 * Speech-to-text: record on the phone, send the audio to the backend,
 * which forwards it to Whisper in the AI service.
 */
export function useVoiceInput() {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const [state, setState] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const listenRef = useRef<PendingListen | null>(null);

  const clearTimer = useCallback(() => {
    const p = listenRef.current;
    if (p) {
      clearInterval(p.timer);
      listenRef.current = null;
    }
    return p;
  }, []);

  useEffect(() => () => {
    const p = clearTimer();
    p?.resolve('');
  }, [clearTimer]);

  const start = useCallback(async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) throw new ApiError('Microphone permission is needed to speak.', 0, 'permission');
    stopSpeaking();
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setState('recording');
  }, [recorder]);

  const finishQuiet = useCallback(async () => {
    try {
      await recorder.stop();
    } catch {
      // ignore if already stopped
    }
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    setState('idle');
  }, [recorder]);

  const uploadRecording = useCallback(async (): Promise<string> => {
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    const uri = recorder.uri;
    if (!uri) {
      setState('idle');
      return '';
    }
    setState('transcribing');
    try {
      const type = Platform.OS === 'web' ? 'audio/webm' : 'audio/m4a';
      const res = await api.upload<{ text: string }>('/v1/stt', { uri, name: Platform.OS === 'web' ? 'voice.webm' : 'voice.m4a', type });
      return res.text.trim();
    } finally {
      setState('idle');
    }
  }, [recorder]);

  /** Stops recording and returns the transcript (or '' if no speech was heard during listen()). */
  const stop = useCallback(async (): Promise<string> => {
    const pending = clearTimer();
    if (pending && !pending.vad.heardSpeech()) {
      await finishQuiet();
      pending.resolve('');
      return '';
    }
    try {
      const text = await uploadRecording();
      if (pending) {
        pending.resolve(text);
        return text;
      }
      if (!text) throw new ApiError("I didn't catch that. Press the mic, speak clearly, then press again.", 0, 'empty');
      return text;
    } catch (e) {
      if (pending) {
        pending.reject(e);
        return '';
      }
      throw e;
    }
  }, [clearTimer, finishQuiet, uploadRecording]);

  /** Hands-free listen: auto-stops on 1.6s silence or 3.5s no-speech. */
  const listen = useCallback(async (): Promise<string> => {
    clearTimer();
    await start();
    return new Promise<string>((resolve, reject) => {
      const vad = createVad();
      const timer = setInterval(() => {
        const s = recorder.getStatus();
        if (!s.isRecording) return;
        const verdict = vad.sample(s.metering);
        if (verdict === 'continue') return;
        clearInterval(timer);
        if (listenRef.current?.timer === timer) listenRef.current = null;
        if (verdict === 'nospeech' || !vad.heardSpeech()) {
          void finishQuiet().then(() => resolve(''), reject);
          return;
        }
        void uploadRecording().then(resolve, reject);
      }, LISTEN.sampleMs);
      listenRef.current = { resolve, reject, vad, timer };
    });
  }, [clearTimer, finishQuiet, recorder, start, uploadRecording]);

  const cancel = useCallback(async () => {
    const pending = clearTimer();
    await finishQuiet();
    pending?.resolve('');
  }, [clearTimer, finishQuiet]);

  return { state, start, stop, listen, cancel };
}
