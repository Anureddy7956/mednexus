import { Ionicons } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { PinGate } from '@/components/PinGate';
import { Screen } from '@/components/Screen';
import { SmartCapture } from '@/components/SmartCapture';
import { tap } from '@/components/ui';
import type { Dose } from '@/data/types';
import { useApi } from '@/hooks/useApi';
import { requestReminderSync } from '@/hooks/useReminders';
import { fill, type TKey } from '@/i18n';
import { api } from '@/services/api';
import { nextDose, tabletWords } from '@/services/simpleHome';
import { speak } from '@/services/speech';
import { useConversation } from '@/services/useConversation';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, type } from '@/theme';

/**
 * Simple Mode: the elder's whole app is this one screen (PRODUCT-DESIGN §2).
 * Gear (long-press + family PIN) · greeting · next tablet · big mic · Camera + SOS.
 * Nothing to read: no drug names, doses or clock digits, no tabs, menus, chat or reply text.
 */
export default function SimpleHome() {
  const router = useRouter();
  const { t, lang, profile, mode } = useApp();
  const doses = useApi<Dose[]>('/v1/medicines/today');
  const conv = useConversation(lang, t);
  const [pinOpen, setPinOpen] = useState(false);
  const [glow] = useState(() => new Animated.Value(0));
  const [beat] = useState(() => new Animated.Value(0));

  const listening = conv.state === 'listening';
  const busy = conv.state === 'thinking';
  const speaking = conv.state === 'speaking';

  // Listening: a soft ring grows out of the mic. Speaking: the mic itself pulses.
  useEffect(() => {
    const run = (v: Animated.Value, on: boolean, duration: number) => {
      if (!on) {
        v.stopAnimation();
        v.setValue(0);
        return undefined;
      }
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: 1, duration, easing: Easing.out(Easing.ease), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration: speaking ? duration : 0, useNativeDriver: true }),
        ]),
      );
      loop.start();
      return loop;
    };
    const a = run(glow, listening, 1200);
    const b = run(beat, speaking, 450);
    return () => {
      a?.stop();
      b?.stop();
    };
  }, [listening, speaking, glow, beat]);

  if (mode === 'SMART') return <Redirect href="/smart" />;

  const firstName = profile?.name.split(' ')[0] ?? '';
  const list = doses.data ?? [];
  const next = nextDose(list);
  const allTaken = list.length > 0 && !next;
  const words = next ? tabletWords(next, (k: TKey) => t(k)) : null;

  const sayNext = () => {
    if (!next || !words) return speak(allTaken ? t('allTakenSpoken') : t('noTablets'), lang);
    const due = next.state === 'DUE' || next.state === 'MISSED';
    speak(fill(due ? t('tabletNow') : t('tabletLater'), { name: firstName, tablet: words.tablet, part: words.part }), lang);
  };

  const markTaken = async (d: Dose) => {
    tap();
    try {
      doses.setData(await api.post<Dose[]>(`/v1/medicines/${d.medicineId}/doses`, { scheduledFor: d.scheduledFor, taken: true }));
      speak(t('tabletDone'), lang);
      requestReminderSync();
    } catch {
      speak(t('networkFail'), lang);
    }
  };

  const micLabel = listening ? t('listening') : speaking ? t('speakingTapToTalk') : busy ? t('thinking') : t('talkToMe');
  const ringScale = glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] });
  const ringOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] });
  const micScale = beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] });

  return (
    <View style={{ flex: 1 }}>
      <Screen
        header={
          <>
            <View style={{ flex: 1 }} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('settings')}
              accessibilityHint={t('familyOnly')}
              delayLongPress={1200}
              onLongPress={() => setPinOpen(true)}
              hitSlop={10}
              style={styles.gear}
            >
              <Ionicons name="settings-outline" size={22} color={colors.textFaint} />
            </Pressable>
          </>
        }
      >
        <Text style={styles.greeting} numberOfLines={2}>
          {t('greeting')}, {firstName}
        </Text>

        <Pressable accessibilityRole="button" accessibilityLabel={words?.tablet ?? t('todayTablet')} onPress={sayNext} style={[styles.tablet, next?.state === 'MISSED' && styles.tabletLate, allTaken && styles.tabletDone]}>
          {doses.loading && !doses.data ? (
            <ActivityIndicator color={colors.primary} style={{ flex: 1 }} />
          ) : next && words ? (
            <>
              <View style={styles.strip} accessibilityElementsHidden>
                {Array.from({ length: 6 }).map((_, i) => (
                  <View key={i} style={styles.pill} />
                ))}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name={words.icon} size={26} color={words.iconColor} />
                  <Text style={styles.tabletTitle} numberOfLines={2}>{words.tablet}</Text>
                </View>
                <Text style={styles.tabletSub}>{words.part}</Text>
              </View>
              <Ionicons name="volume-high" size={26} color={colors.primary} style={{ marginRight: 4 }} />
              <Pressable accessibilityRole="button" accessibilityLabel={t('markTaken')} onPress={() => void markTaken(next)} style={styles.tick} hitSlop={6}>
                <Ionicons name="checkmark" size={38} color={colors.white} />
              </Pressable>
            </>
          ) : (
            <>
              <Ionicons name={allTaken ? 'checkmark-circle' : 'medical-outline'} size={44} color={allTaken ? colors.success : colors.textMuted} />
              <Text style={[styles.tabletTitle, { flex: 1 }]}>{allTaken ? t('allTaken') : t('noTablets')}</Text>
              <Ionicons name="volume-high" size={26} color={colors.primary} />
            </>
          )}
        </Pressable>

        <View style={styles.micWrap}>
          <Animated.View style={[styles.ring, { transform: [{ scale: ringScale }], opacity: ringOpacity }]} />
          <Animated.View style={[styles.micHalo, { transform: [{ scale: micScale }] }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={micLabel}
              onPress={() => {
                if (busy) return;
                tap();
                void conv.onMicPress();
              }}
              style={({ pressed }) => [styles.mic, listening && { backgroundColor: colors.danger }, pressed && { transform: [{ scale: 0.96 }] }]}
            >
              {busy ? <ActivityIndicator color={colors.white} size="large" /> : <Ionicons name={listening ? 'stop' : 'mic'} size={72} color={colors.white} />}
            </Pressable>
          </Animated.View>
          <Text style={styles.micTitle}>{micLabel}</Text>
        </View>

        <View style={styles.tiles}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('camera')}
            onPress={() => void conv.openCamera('AUTO')}
            style={({ pressed }) => [styles.tile, styles.cameraTile, pressed && { opacity: 0.8 }]}
          >
            <Ionicons name="camera" size={44} color={colors.info} />
            <Text style={[styles.tileTitle, { color: colors.info }]}>{t('camera')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`SOS. ${t('help')}`}
            onPress={() => router.push('/sos')}
            style={({ pressed }) => [styles.tile, styles.sosTile, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.sosText}>SOS</Text>
            <Text style={[styles.tileTitle, { color: colors.white }]}>{t('help')}</Text>
          </Pressable>
        </View>
      </Screen>
      {conv.state === 'camera' && conv.pendingCamera && (
        <SmartCapture
          hint={conv.pendingCamera === 'AUTO' ? undefined : conv.pendingCamera}
          lang={lang}
          onResult={conv.onCameraResult}
          onCancel={conv.cancelCamera}
        />
      )}
      {pinOpen && (
        <PinGate
          onClose={() => setPinOpen(false)}
          onUnlock={() => {
            setPinOpen(false);
            router.push('/settings');
          }}
        />
      )}
    </View>
  );
}

const MIC = 170;
const styles = StyleSheet.create({
  gear: { padding: 8, borderRadius: radius.pill },
  greeting: { ...type.h1, fontSize: 30 },
  tablet: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, minHeight: 110,
    borderRadius: radius.xl, backgroundColor: colors.warningSoft, borderWidth: 2, borderColor: '#F5D9A8',
  },
  tabletLate: { backgroundColor: colors.dangerSoft, borderColor: '#F7C4C4' },
  tabletDone: { backgroundColor: colors.successSoft, borderColor: '#BFE5CF' },
  strip: {
    width: 70, height: 52, borderRadius: 10, backgroundColor: '#E4E8EE',
    flexDirection: 'row', flexWrap: 'wrap', padding: 6, gap: 5, justifyContent: 'center', alignContent: 'center',
  },
  pill: { width: 15, height: 15, borderRadius: 8, backgroundColor: colors.white },
  tabletTitle: { fontSize: 22, fontWeight: '800', color: colors.text, flexShrink: 1 },
  tabletSub: { fontSize: 18, fontWeight: '600', color: colors.textMuted },
  tick: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  micWrap: { alignItems: 'center', paddingVertical: space.xl, gap: space.sm },
  ring: { position: 'absolute', top: space.xl, width: MIC + 56, height: MIC + 56, borderRadius: (MIC + 56) / 2, backgroundColor: colors.primary },
  micHalo: {
    width: MIC + 56, height: MIC + 56, borderRadius: (MIC + 56) / 2,
    backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm,
  },
  mic: { width: MIC, height: MIC, borderRadius: MIC / 2, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  micTitle: { fontSize: 26, fontWeight: '800', color: colors.text, textAlign: 'center' },
  tiles: { flexDirection: 'row', gap: space.md },
  tile: { flex: 1, minHeight: 140, borderRadius: radius.xl, alignItems: 'center', justifyContent: 'center', padding: space.md, gap: 6 },
  cameraTile: { backgroundColor: colors.infoSoft, borderWidth: 2, borderColor: '#C9DBFB' },
  sosTile: { backgroundColor: colors.danger },
  sosText: { fontSize: 40, fontWeight: '900', color: colors.white, letterSpacing: 1 },
  tileTitle: { fontSize: 20, fontWeight: '800' },
});
