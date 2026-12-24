import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { EmptyState, ErrorBanner } from '@/components/feedback';
import { Screen } from '@/components/Screen';
import { Button, Card, Row, SectionLabel } from '@/components/ui';
import type { Medicine } from '@/data/types';
import { useApi } from '@/hooks/useApi';
import { requestReminderSync } from '@/hooks/useReminders';
import { api, qs } from '@/services/api';
import { colors, radius, space, type } from '@/theme';

const PRESETS = [
  { label: 'Morning 8', time: '08:00' },
  { label: 'Morning 9', time: '09:00' },
  { label: 'Afternoon 1', time: '13:00' },
  { label: 'Evening 6', time: '18:00' },
  { label: 'Night 9', time: '21:00' },
];

/** Add/remove medicines (for yourself, or for a parent with ?patientId=). Reminders follow these times. */
export default function Medicines() {
  const router = useRouter();
  const { patientId } = useLocalSearchParams<{ patientId?: string }>();
  const meds = useApi<Medicine[]>(`/v1/medicines${qs({ patientId })}`);
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [dose, setDose] = useState('');
  const [times, setTimes] = useState<string[]>(['09:00']);
  const [error, setError] = useState<Error | null>(null);

  const toggleTime = (t: string) => setTimes((ts) => (ts.includes(t) ? ts.filter((x) => x !== t) : [...ts, t].sort()));

  const add = async () => {
    setError(null);
    try {
      if (!name.trim() || !dose.trim() || times.length === 0) throw new Error('Enter the medicine name, dose and at least one time.');
      await api.post('/v1/medicines', { patientId, name: name.trim(), purpose: purpose.trim() || undefined, dose: dose.trim(), times });
      requestReminderSync();
      setName('');
      setPurpose('');
      setDose('');
      meds.refresh();
    } catch (e) {
      setError(e as Error);
    }
  };

  const remove = (m: Medicine) =>
    Alert.alert('Stop this medicine?', `${m.name} will no longer be reminded.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: () => api.del(`/v1/medicines/${m.id}`).then(() => { requestReminderSync(); return meds.refresh(); }).catch((e) => setError(e)),
      },
    ]);

  return (
    <Screen
      header={
        <>
          <Pressable accessibilityLabel="Back" onPress={() => router.back()} hitSlop={12}>
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </Pressable>
          <Text style={[type.h2, { flex: 1 }]}>Medicines</Text>
        </>
      }
    >
      <ErrorBanner error={meds.error} onRetry={meds.refresh} />
      {meds.data?.length === 0 && <EmptyState icon="medical-outline" title="No medicines yet" hint="Add each medicine once. MedNexus reminds at these times and alerts family if a dose is missed." />}
      {meds.data?.map((m) => (
        <Card key={m.id} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={type.h3}>{m.name}{m.purpose ? ` (${m.purpose})` : ''}</Text>
            <Text style={type.small}>{m.dose} · {m.times.join(', ')}</Text>
          </View>
          <Pressable accessibilityLabel={`Stop ${m.name}`} onPress={() => remove(m)} hitSlop={10}>
            <Ionicons name="trash-outline" size={22} color={colors.danger} />
          </Pressable>
        </Card>
      ))}

      <Card style={{ gap: space.sm }}>
        <SectionLabel>Add a medicine</SectionLabel>
        <TextInput value={name} onChangeText={setName} placeholder="Name, e.g. Amlodipine" placeholderTextColor={colors.textFaint} style={styles.input} />
        <TextInput value={purpose} onChangeText={setPurpose} placeholder="What is it for? (BP, sugar…)" placeholderTextColor={colors.textFaint} style={styles.input} />
        <TextInput value={dose} onChangeText={setDose} placeholder="Dose, e.g. 5 mg · 1 tablet" placeholderTextColor={colors.textFaint} style={styles.input} />
        <Text style={type.small}>When?</Text>
        <Row style={{ flexWrap: 'wrap' }}>
          {PRESETS.map((p) => {
            const active = times.includes(p.time);
            return (
              <Pressable key={p.time} onPress={() => toggleTime(p.time)} style={[styles.chip, active && styles.chipActive]}>
                <Text style={{ fontWeight: '700', color: active ? colors.primary : colors.textMuted }}>{p.label}</Text>
              </Pressable>
            );
          })}
        </Row>
        <ErrorBanner error={error} />
        <Button label="Add medicine" icon="add" onPress={add} />
      </Card>
      <Text style={[type.small, { textAlign: 'center' }]}>Only change medicines as your doctor advised.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space.md, fontSize: 16, color: colors.text },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  chipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
});
