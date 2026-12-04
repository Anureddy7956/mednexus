import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ErrorBanner } from '@/components/feedback';
import { Button, Row, tap } from '@/components/ui';
import type { Appointment, ChatAction, ChatMessage, Report } from '@/data/types';
import { useApi } from '@/hooks/useApi';
import { api } from '@/services/api';
import { sendChat } from '@/services/chat';
import { formatWhen } from '@/services/format';
import { uid } from '@/services/id';
import { speak, useVoiceInput } from '@/services/speech';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, type } from '@/theme';

const SUGGESTIONS = ['What did my last report say?', 'Which medicines today?', 'Fever since yesterday'];

export function ChatView() {
  const router = useRouter();
  const { lang, t } = useApp();
  const history = useApi<ChatMessage[]>('/v1/chat');
  const voice = useVoiceInput();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const list = useRef<FlatList<ChatMessage>>(null);
  const chat = history.data ?? [];

  const append = (m: ChatMessage) => history.setData((c) => [...(c ?? []), m]);
  const local = (text: string): ChatMessage => ({ id: uid('local'), role: 'ASSISTANT', text, severity: null, actions: null, createdAt: new Date().toISOString() });

  const send = async (text: string, imageKey?: string) => {
    const clean = text.trim();
    if (!clean || busy) return;
    setInput('');
    setError(null);
    append({ id: uid('u'), role: 'USER', text: clean, severity: null, actions: null, imageKey, createdAt: new Date().toISOString() });
    setBusy(true);
    try {
      const r = await sendChat(clean, imageKey);
      append(r);
      if (r.severity === 'EMERGENCY') router.push('/sos');
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };

  const onMic = async () => {
    tap();
    setError(null);
    try {
      if (voice.state === 'idle') return await voice.start();
      if (voice.state === 'recording') {
        const text = await voice.stop();
        if (text) send(text);
      }
    } catch (e) {
      setError(e as Error);
    }
  };

  const onCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    const result = perm.granted
      ? await ImagePicker.launchCameraAsync({ quality: 0.6 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.6, mediaTypes: ['images'] });
    if (result.canceled || !result.assets[0]) return;
    setBusy(true);
    try {
      const a = result.assets[0];
      const report = await api.upload<Report & { imageKey: string }>('/v1/reports', { uri: a.uri, name: 'photo.jpg', type: a.mimeType ?? 'image/jpeg' }, { kind: 'SYMPTOM' });
      setBusy(false);
      await send(input || 'I attached a photo of my symptom', report.imageKey);
    } catch (e) {
      setError(e as Error);
      setBusy(false);
    }
  };

  const onAction = async (a: ChatAction['action']) => {
    if (a === 'sos') return router.push('/sos');
    try {
      if (a === 'book') {
        const appt = await api.post<Appointment>('/v1/appointments', {});
        append(local(`✓ Booked ${appt.doctor.name}: ${formatWhen(appt.startsAt)}, token #${appt.token}`));
      } else {
        await api.post('/v1/chat/remind', { days: 2, text: 'How are you feeling now? Tell MedNexus.' });
        append(local('✓ Reminder set for 2 days from now.'));
      }
    } catch (e) {
      setError(e as Error);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      <FlatList
        ref={list}
        data={chat}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingVertical: space.md, gap: space.sm }}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <Bubble m={item} onAction={onAction} onSpeak={() => speak(item.text, lang)} />}
        ListHeaderComponent={<ErrorBanner error={history.error} onRetry={history.refresh} />}
        ListFooterComponent={
          <>
            {busy && <Text style={[type.small, { padding: space.sm }]}>MedNexus is typing…</Text>}
            <ErrorBanner error={error} />
          </>
        }
      />
      {chat.length < 3 && (
        <Row style={{ flexWrap: 'wrap', marginBottom: space.sm }}>
          {SUGGESTIONS.map((s) => (
            <Pressable key={s} onPress={() => send(s)} style={styles.suggestion}>
              <Text style={styles.suggestionText}>{s}</Text>
            </Pressable>
          ))}
        </Row>
      )}
      <View style={styles.inputBar}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={voice.state === 'recording' ? t('listening') : t('askAnything')}
          placeholderTextColor={colors.textFaint}
          style={styles.input}
          multiline
          maxLength={2000}
          accessibilityLabel="Message"
        />
        <IconBtn icon="camera-outline" label="Attach photo" onPress={onCamera} />
        <IconBtn icon={voice.state === 'recording' ? 'stop' : 'mic-outline'} label={voice.state === 'recording' ? 'Stop and send' : 'Speak'} onPress={onMic} active={voice.state === 'recording'} />
        <IconBtn icon="arrow-up" label="Send" onPress={() => send(input)} solid />
      </View>
    </KeyboardAvoidingView>
  );
}

function IconBtn({ icon, label, onPress, solid, active }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; solid?: boolean; active?: boolean }) {
  const bg = solid ? colors.primary : active ? colors.danger : colors.primarySoft;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} style={[styles.iconBtn, { backgroundColor: bg }]}>
      <Ionicons name={icon} size={20} color={solid || active ? colors.white : colors.primary} />
    </Pressable>
  );
}

const SEVERITY = {
  NOT_SERIOUS: { bg: colors.successSoft, fg: colors.success, label: 'NOT SERIOUS' },
  SEE_DOCTOR: { bg: colors.warningSoft, fg: colors.warning, label: 'SEE YOUR DOCTOR' },
  EMERGENCY: { bg: colors.dangerSoft, fg: colors.danger, label: 'EMERGENCY' },
} as const;

function Bubble({ m, onAction, onSpeak }: { m: ChatMessage; onAction: (a: ChatAction['action']) => void; onSpeak: () => void }) {
  if (m.role === 'USER') {
    return (
      <View style={[styles.bubble, styles.mine]}>
        <Text style={styles.mineText}>{m.text}</Text>
        {m.imageKey && (
          <Row gap={4} style={{ marginTop: 6 }}>
            <Ionicons name="image-outline" size={14} color="#CDEBE5" />
            <Text style={{ color: '#CDEBE5', fontSize: 12 }}>photo</Text>
          </Row>
        )}
      </View>
    );
  }
  const sev = m.severity ? SEVERITY[m.severity] : null;
  return (
    <Pressable onLongPress={onSpeak} style={[styles.bubble, styles.theirs, sev && { backgroundColor: sev.bg }]}>
      {sev && (
        <Row gap={6} style={{ marginBottom: 4 }}>
          <View style={[styles.dot, { backgroundColor: sev.fg }]} />
          <Text style={[type.label, { color: sev.fg }]}>{sev.label}</Text>
        </Row>
      )}
      <Text style={type.body}>{m.text}</Text>
      {m.actions && m.actions.length > 0 && (
        <Row style={{ marginTop: space.sm, flexWrap: 'wrap' }}>
          {m.actions.map((a, i) => (
            <Button
              key={a.label}
              label={a.label}
              size="sm"
              tone={a.action === 'sos' ? 'danger' : i === 0 ? 'info' : 'neutral'}
              variant={i === 0 ? 'solid' : 'soft'}
              onPress={() => onAction(a.action)}
            />
          ))}
        </Row>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bubble: { maxWidth: '86%', borderRadius: radius.lg, padding: space.md },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary, borderBottomRightRadius: 4 },
  mineText: { color: colors.white, fontSize: 15, lineHeight: 21 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 6, backgroundColor: colors.white,
    borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, padding: 6, marginBottom: space.sm,
  },
  input: { flex: 1, minHeight: 40, maxHeight: 120, fontSize: 16, paddingHorizontal: space.sm, paddingVertical: 10, color: colors.text },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  suggestion: {
    borderWidth: 1, borderColor: colors.primaryRing, backgroundColor: colors.white,
    borderRadius: radius.pill, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center',
  },
  suggestionText: { color: colors.primary, fontWeight: '600', fontSize: 13 },
});
