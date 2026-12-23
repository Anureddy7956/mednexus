import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Row } from '@/components/ui';
import { api } from '@/services/api';
import { setUpdateBusy } from '@/services/appUpdate';
import { callNumber, getEmergencyLocation, NATIONAL_AMBULANCE, NATIONAL_EMERGENCY } from '@/services/emergency';
import { speak, stopSpeaking } from '@/services/speech';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, type } from '@/theme';

const COUNTDOWN = 5;
type Step = 'pending' | 'done' | 'failed' | 'waiting';

/** Emergency SOS — dials the trusted hospital, alerts family + doctor, shares location with consent. */
export default function SOS() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, lang, profile } = useApp();
  const [left, setLeft] = useState(COUNTDOWN);
  const [called, setCalled] = useState(false);
  const [eventId, setEventId] = useState<string | null>(null);
  const [alertStep, setAlertStep] = useState<Step>('pending');
  const [alerted, setAlerted] = useState(0);
  const [locState, setLocState] = useState<'ask' | 'sharing' | 'denied'>('ask');
  const [pulse] = useState(() => new Animated.Value(0));

  // Never reload into an app update while SOS is open.
  useEffect(() => {
    setUpdateBusy('sos', true);
    return () => setUpdateBusy('sos', false);
  }, []);

  const hospitalName = profile?.trustedHospitalName ?? 'Ambulance';
  const hospitalPhone = profile?.trustedHospitalPhone || NATIONAL_AMBULANCE;
  const contacts = profile?.emergencyContacts ?? [];

  useEffect(() => {
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    speak(`Calling ${hospitalName}`, lang);
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => {
      loop.stop();
      stopSpeaking();
    };
  }, [hospitalName, lang, pulse]);

  const placeCall = async () => {
    setCalled(true);
    setLeft(0);
    // Alert family in parallel with the phone call; the call never waits for the network.
    api
      .post<{ event: { id: string }; alerted: number }>('/v1/sos', {})
      .then((r) => {
        setEventId(r.event.id);
        setAlerted(r.alerted);
        setAlertStep('done');
      })
      .catch(() => setAlertStep('failed'));
    await callNumber(hospitalPhone);
  };

  useEffect(() => {
    if (called) return;
    const id = setTimeout(() => (left <= 1 ? placeCall() : setLeft(left - 1)), 1000);
    return () => clearTimeout(id);
    // placeCall is intentionally excluded: the countdown should only react to the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, called]);

  const shareLocation = async () => {
    const loc = await getEmergencyLocation();
    if (!loc) return setLocState('denied');
    setLocState('sharing');
    if (eventId) api.post(`/v1/sos/${eventId}/location`, loc).catch(() => {});
    else api.post<{ event: { id: string } }>('/v1/sos', loc).then((r) => setEventId(r.event.id)).catch(() => {});
  };

  const imSafe = async () => {
    if (eventId) await api.post(`/v1/sos/${eventId}/resolve`).catch(() => {});
    router.back();
  };

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }} bounces={false}>
        <View style={[styles.hero, { paddingTop: insets.top + space.lg }]}>
          <View style={styles.phoneWrap}>
            <Animated.View style={[styles.pulse, { transform: [{ scale }], opacity }]} />
            <Pressable accessibilityRole="button" accessibilityLabel="Call now" onPress={() => !called && placeCall()} style={styles.phone}>
              <Ionicons name="call" size={44} color={colors.danger} />
            </Pressable>
          </View>
          <Text style={styles.heroTitle}>{called ? `Calling ${hospitalName}…` : `Calling in ${left}…`}</Text>
          <Text style={styles.heroSub}>{profile?.trustedHospitalPhone ? `Your trusted hospital · ${NATIONAL_AMBULANCE} if no answer` : 'No trusted hospital set · calling 108'}</Text>
          {!called && (
            <Row style={{ marginTop: space.lg, alignSelf: 'stretch' }}>
              <Button label="Call now" icon="call" textColor={colors.danger} onPress={placeCall} style={styles.heroBtn} />
              <Button label={t('cancel')} variant="outline" textColor={colors.white} onPress={() => router.back()} style={[styles.heroBtn, styles.heroBtnOutline]} />
            </Row>
          )}
        </View>

        <View style={{ padding: space.lg, gap: space.md }}>
          {locState === 'sharing' ? (
            <StepRow state="done" text="Live location shared with family" />
          ) : locState === 'denied' ? (
            <Text style={type.small}>Location not shared.</Text>
          ) : (
            <Button label="Share my location with family" icon="location" tone="info" variant="soft" onPress={shareLocation} />
          )}

          <StepRow
            state={called ? alertStep : 'pending'}
            text={alertStep === 'done' ? `${alerted} family member${alerted === 1 ? '' : 's'} & doctor alerted` : alertStep === 'failed' ? 'Could not alert family (no internet) — call them below' : 'Alerting family & doctor'}
          />
          <StepRow state={alertStep === 'done' ? 'waiting' : 'pending'} text="Waiting for family to respond" />

          <View style={styles.eCard} accessibilityLabel="Emergency medical card">
            <Text style={[type.label, { color: colors.danger }]}>Emergency card · {profile?.name}</Text>
            <View style={styles.eGrid}>
              <Field k="Blood group" v={profile?.bloodGroup || '—'} />
              <Field k="Allergy" v={profile?.allergies.join(', ') || 'None recorded'} />
              <Field k="Conditions" v={profile?.conditions.join(', ') || '—'} />
              <Field k="Family doctor" v={profile?.familyDoctor?.name ?? '—'} />
            </View>
          </View>

          {contacts.length > 0 && (
            <>
              <Text style={type.label}>Call family</Text>
              {contacts.map((c) => (
                <Button key={c.id} label={`${c.name} · ${c.phone}`} icon="call-outline" tone="neutral" variant="soft" onPress={() => callNumber(c.phone)} />
              ))}
            </>
          )}

          <Text style={[type.label, { marginTop: space.sm }]}>No answer? Call directly</Text>
          <Row>
            <Button label={`Ambulance ${NATIONAL_AMBULANCE}`} tone="danger" icon="call" onPress={() => callNumber(NATIONAL_AMBULANCE)} style={{ flex: 1 }} />
            <Button label={`Emergency ${NATIONAL_EMERGENCY}`} tone="danger" variant="outline" icon="call" onPress={() => callNumber(NATIONAL_EMERGENCY)} style={{ flex: 1 }} />
          </Row>
          {called && <Button label={t('imSafe')} tone="success" variant="soft" icon="checkmark-circle" onPress={imSafe} />}
        </View>
      </ScrollView>
    </View>
  );
}

function StepRow({ state, text }: { state: Step; text: string }) {
  const icon = state === 'done' ? 'checkmark-circle' : state === 'failed' ? 'alert-circle' : state === 'waiting' ? 'ellipsis-horizontal-circle' : 'ellipse-outline';
  const color = state === 'done' ? colors.success : state === 'failed' ? colors.danger : state === 'waiting' ? colors.warning : colors.textFaint;
  return (
    <Row>
      <Ionicons name={icon} size={24} color={color} />
      <Text style={[type.body, { flex: 1 }, state === 'pending' && { color: colors.textFaint }]}>{text}</Text>
    </Row>
  );
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <View style={{ width: '50%', paddingVertical: 6, paddingRight: 6 }}>
      <Text style={type.small}>{k}</Text>
      <Text style={[type.h3, { fontSize: 17 }]}>{v}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: colors.danger, alignItems: 'center', paddingHorizontal: space.lg, paddingBottom: space.xl, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  phoneWrap: { width: 130, height: 130, alignItems: 'center', justifyContent: 'center', marginBottom: space.md },
  pulse: { position: 'absolute', width: 110, height: 110, borderRadius: 55, backgroundColor: colors.white },
  phone: { width: 100, height: 100, borderRadius: 50, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: colors.white, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  heroSub: { color: '#FFE1E1', fontSize: 14, marginTop: 4, textAlign: 'center' },
  heroBtn: { flex: 1, backgroundColor: colors.white },
  heroBtnOutline: { backgroundColor: 'transparent', borderColor: colors.white },
  eCard: { borderWidth: 2, borderColor: colors.danger, borderRadius: radius.lg, padding: space.lg, backgroundColor: colors.white },
  eGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.sm },
});
