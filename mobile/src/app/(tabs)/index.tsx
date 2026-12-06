import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { EmptyState, ErrorBanner, HeaderIcons } from '@/components/feedback';
import { LanguagePicker } from '@/components/LanguagePicker';
import { LiveScan } from '@/components/LiveScan';
import { Screen } from '@/components/Screen';
import { Button, Card, Row, tap } from '@/components/ui';
import type { Dose } from '@/data/types';
import { useApi } from '@/hooks/useApi';
import { api } from '@/services/api';
import { speak } from '@/services/speech';
import { useConversation } from '@/services/useConversation';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, type } from '@/theme';

/** Simple Mode — for elderly users who may not read. Big mic, today's tablet, Show, SOS. */
export default function SimpleMode() {
  const router = useRouter();
  const { t, lang, profile } = useApp();
  const doses = useApi<Dose[]>('/v1/medicines/today');
  const conv = useConversation(lang, t);
  const [error, setError] = useState<Error | null>(null);
  const [pulse] = useState(() => new Animated.Value(0));

  const list = doses.data ?? [];
  const next = list.find((d) => d.state === 'DUE' || d.state === 'MISSED') ?? list.find((d) => d.state === 'UPCOMING') ?? list[list.length - 1];
  const listening = conv.state === 'listening';
  const busy = conv.state === 'thinking';
  const speaking = conv.state === 'speaking';

  useEffect(() => {
    if (!listening) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1200, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [listening, pulse]);

  const markTaken = async (d: Dose) => {
    try {
      doses.setData(await api.post<Dose[]>(`/v1/medicines/${d.medicineId}/doses`, { scheduledFor: d.scheduledFor, taken: d.state !== 'TAKEN' }));
    } catch (e) {
      setError(e as Error);
    }
  };

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] });
  const firstName = profile?.name.split(' ')[0] ?? '';

  const micLabel = listening ? t('listening') : speaking ? t('speakingTapToTalk') : t('pressAndSpeak');

  return (
    <View style={{ flex: 1 }}>
      <Screen
        header={
          <>
            <LanguagePicker />
            <HeaderIcons />
          </>
        }
      >
      <Text style={type.h1} numberOfLines={2}>{t('greeting')}, {firstName}</Text>
      <ErrorBanner error={doses.error} onRetry={doses.refresh} />

      {next ? (
        <>
          <Card tone={next.state === 'MISSED' ? 'danger' : 'warning'} style={styles.tablet}>
            <View style={styles.stripArt} accessibilityElementsHidden>
              {Array.from({ length: 6 }).map((_, i) => (
                <View key={i} style={styles.pill} />
              ))}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={type.label}>{t('todayTablet')}</Text>
              <Text style={type.h3} numberOfLines={2}>{next.name}</Text>
              <Text style={type.small}>{next.dose} · {next.clock}{next.state === 'MISSED' ? ' · missed' : ''}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Read aloud"
              onPress={() => speak(`${t('todayTablet')}: ${next.name}, ${next.dose}, ${next.clock}`, lang)}
              style={styles.speaker}
              hitSlop={8}
            >
              <Ionicons name="volume-high" size={22} color={colors.warning} />
            </Pressable>
          </Card>
          <Button
            label={next.state === 'TAKEN' ? `✓ ${t('tabletTaken')}` : t('markTaken')}
            tone={next.state === 'TAKEN' ? 'success' : 'primary'}
            variant={next.state === 'TAKEN' ? 'soft' : 'solid'}
            icon={next.state === 'TAKEN' ? undefined : 'checkmark-circle'}
            size="lg"
            onPress={() => markTaken(next)}
          />
        </>
      ) : (
        doses.data && <EmptyState icon="medical-outline" title="No medicines added yet" action={{ label: 'Add medicines', onPress: () => router.push('/medicines') }} />
      )}

      <View style={styles.micWrap}>
        <Animated.View style={[styles.ring, { transform: [{ scale: ringScale }], opacity: ringOpacity }]} />
        <View style={styles.micHalo}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={micLabel}
            accessibilityHint={t('pressHint')}
            onPress={() => {
              if (!busy) {
                tap();
                void conv.onMicPress();
              }
            }}
            style={({ pressed }) => [styles.mic, listening && { backgroundColor: colors.danger }, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            {busy ? (
              <ActivityIndicator color={colors.white} size="large" />
            ) : (
              <Ionicons name={listening ? 'stop' : 'mic'} size={64} color={colors.white} />
            )}
          </Pressable>
        </View>
        <Text style={styles.micTitle}>{micLabel}</Text>
        <Text style={[type.small, { textAlign: 'center' }]}>{listening ? 'Speak now' : t('pressHint')}</Text>
        {conv.state !== 'idle' && (
          <Pressable accessibilityRole="button" onPress={() => void conv.stopAll()} style={styles.stopBtn} hitSlop={8}>
            <Text style={styles.stopText}>{t('stopTalking')}</Text>
          </Pressable>
        )}
      </View>

      <ErrorBanner error={conv.error ?? error} />

      {conv.heard !== '' && !listening && (
        <View style={styles.heard}>
          <Text style={styles.heardText}>“{conv.heard}”</Text>
        </View>
      )}

      {conv.reply && (
        <Card tone={conv.reply.severity === 'EMERGENCY' ? 'danger' : conv.reply.severity === 'NOT_SERIOUS' ? 'success' : undefined}>
          <Row style={{ alignItems: 'flex-start' }}>
            <Text style={[type.body, { flex: 1 }]}>{conv.reply.text}</Text>
            <Pressable accessibilityLabel="Repeat aloud" onPress={() => speak(conv.reply!.text, lang)} hitSlop={10}>
              <Ionicons name="volume-high" size={22} color={colors.primary} />
            </Pressable>
          </Row>
          {conv.reply.awaitingYesNo && (
            <Row style={{ marginTop: space.md }}>
              <Button label="Book" onPress={() => void conv.bookFallback()} style={{ flexGrow: 1 }} />
            </Row>
          )}
        </Card>
      )}

      <Row gap={space.md} style={{ alignItems: 'stretch' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('show')}. ${t('showHint')}`}
          onPress={() => void conv.openCamera('STRIP')}
          style={({ pressed }) => [styles.bigTile, styles.showTile, pressed && { opacity: 0.8 }]}
        >
          <Ionicons name="camera-outline" size={34} color={colors.info} />
          <Text style={[styles.tileTitle, { color: colors.info }]}>{t('show')}</Text>
          <Text style={[styles.tileSub, { color: colors.info }]}>{t('showHint')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`SOS. ${t('help')}`}
          onPress={() => router.push('/sos')}
          style={({ pressed }) => [styles.bigTile, styles.sosTile, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.sosText}>SOS</Text>
          <Text style={[styles.tileTitle, { color: colors.white }]}>{t('help')}</Text>
        </Pressable>
      </Row>
      </Screen>
      {conv.state === 'camera' && conv.pendingCamera && (
        <LiveScan kind={conv.pendingCamera} lang={lang} onResult={conv.onCameraResult} onCancel={conv.cancelCamera} />
      )}
    </View>
  );
}

const MIC = 150;
const styles = StyleSheet.create({
  tablet: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  stripArt: {
    width: 64, height: 46, borderRadius: 8, backgroundColor: '#E4E8EE',
    flexDirection: 'row', flexWrap: 'wrap', padding: 5, gap: 4, justifyContent: 'center', alignContent: 'center',
  },
  pill: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.white },
  speaker: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  micWrap: { alignItems: 'center', paddingVertical: space.lg, gap: space.xs },
  ring: { position: 'absolute', top: space.lg, width: MIC + 50, height: MIC + 50, borderRadius: (MIC + 50) / 2, backgroundColor: colors.primary },
  micHalo: {
    width: MIC + 50, height: MIC + 50, borderRadius: (MIC + 50) / 2,
    backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.md,
  },
  mic: { width: MIC, height: MIC, borderRadius: MIC / 2, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  micTitle: { fontSize: 24, fontWeight: '800', color: colors.text, textAlign: 'center' },
  stopBtn: { marginTop: space.xs, paddingVertical: 6, paddingHorizontal: 14 },
  stopText: { fontSize: 15, fontWeight: '700', color: colors.textMuted },
  heard: { alignSelf: 'flex-end', backgroundColor: colors.primary, borderRadius: radius.lg, padding: space.md, maxWidth: '85%' },
  heardText: { color: colors.white, fontSize: 16 },
  bigTile: { flex: 1, minHeight: 130, borderRadius: radius.xl, alignItems: 'center', justifyContent: 'center', padding: space.md, gap: 4 },
  showTile: { backgroundColor: colors.infoSoft, borderWidth: 1.5, borderColor: '#C9DBFB' },
  sosTile: { backgroundColor: colors.danger },
  sosText: { fontSize: 34, fontWeight: '900', color: colors.white, letterSpacing: 1 },
  tileTitle: { fontSize: 18, fontWeight: '800' },
  tileSub: { fontSize: 12, textAlign: 'center' },
});
