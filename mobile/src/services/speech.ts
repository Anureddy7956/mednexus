import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';
import { speechTagFor, type Lang } from '@/i18n';
import { api, ApiError } from './api';

/** Text-to-speech in the user's language (runs on the phone, works offline). */
export function speak(text: string, lang: Lang) {
  Speech.stop();
  Speech.speak(text, { language: speechTagFor(lang), rate: 0.9 });
}

export const stopSpeaking = () => Speech.stop();

/**
 * Speech-to-text: record on the phone, send the audio to the backend,
 * which forwards it to Whisper (or Gemini) in the AI service.
 * Press once to start, press again to stop and transcribe.
 */
export function useVoiceInput() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [state, setState] = useState<'idle' | 'recording' | 'transcribing'>('idle');

  const start = useCallback(async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) throw new ApiError('Microphone permission is needed to speak.', 0, 'permission');
    stopSpeaking();
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setState('recording');
  }, [recorder]);

  /** Stops recording and returns the transcript. */
  const stop = useCallback(async (): Promise<string> => {
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    const uri = recorder.uri;
    if (!uri) {
      setState('idle');
      throw new ApiError('Nothing was recorded.', 0, 'empty');
    }
    setState('transcribing');
    try {
      const type = Platform.OS === 'web' ? 'audio/webm' : 'audio/m4a';
      const res = await api.upload<{ text: string }>('/v1/stt', { uri, name: Platform.OS === 'web' ? 'voice.webm' : 'voice.m4a', type });
      const text = res.text.trim();
      if (!text) throw new ApiError("I didn't catch that. Press the mic, speak clearly, then press again.", 0, 'empty');
      return text;
    } finally {
      setState('idle');
    }
  }, [recorder]);

  return { state, start, stop };
}
