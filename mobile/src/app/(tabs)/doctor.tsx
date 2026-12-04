import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { EmptyState, ErrorBanner, HeaderIcons } from '@/components/feedback';
import { Screen } from '@/components/Screen';
import { Button, Card, Pill, Row, SectionLabel, type Tone } from '@/components/ui';
import type { Appointment, DoctorPatient, Risk, Suggestion } from '@/data/types';
import { useApi } from '@/hooks/useApi';
import { api } from '@/services/api';
import { formatClock, timeAgo } from '@/services/format';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, type } from '@/theme';

const riskTone: Record<Risk, Tone> = { CRITICAL: 'danger', MODERATE: 'warning', LOW: 'success' };

/** Doctor Dashboard — patients sorted by risk; nothing reaches a family until the doctor approves. */
export default function DoctorDashboard() {
  const { profile } = useApp();
  const patients = useApi<DoctorPatient[]>('/v1/doctor/patients');
  const today = useApi<(Appointment & { patient: { name: string } })[]>('/v1/doctor/appointments');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const list = patients.data ?? [];
  const selected = list.find((p) => p.id === selectedId) ?? list.find((p) => p.pending.length > 0) ?? list[0];

  return (
    <Screen
      header={
        <>
          <View style={{ flex: 1 }}>
            <Text style={type.h2}>{profile?.name} · My patients</Text>
            <Text style={type.small}>{list.length} patients · sorted by risk</Text>
          </View>
          <HeaderIcons />
        </>
      }
    >
      <ErrorBanner error={patients.error} onRetry={patients.refresh} />

      {list.length === 0 && patients.data && (
        <EmptyState icon="people-outline" title="No patients yet" hint="Families choose you as their family doctor in their MedNexus profile." />
      )}

      {list.map((p) => (
        <PatientRow key={p.id} p={p} active={p.id === selected?.id} onPress={() => setSelectedId(p.id)} />
      ))}

      {selected && selected.pending.length === 0 && (
        <Card tone="success">
          <Text style={type.body}>Nothing waiting for review for {selected.name}.</Text>
        </Card>
      )}
      {selected?.pending.map((s) => (
        <Review key={s.id} s={s} patientName={selected.name} onDone={patients.refresh} />
      ))}

      {today.data && today.data.length > 0 && (
        <Card>
          <SectionLabel>Upcoming appointments</SectionLabel>
          {today.data.map((a) => (
            <Row key={a.id} style={{ minHeight: 36 }}>
              <Text style={[type.body, { width: 80, fontWeight: '700' }]}>{formatClock(new Date(a.startsAt))}</Text>
              <Text style={[type.body, { flex: 1 }]}>{a.patient.name}</Text>
              <Pill text={`#${a.token}`} tone="info" />
            </Row>
          ))}
        </Card>
      )}

      <Card tone="primary">
        <Row>
          <Ionicons name="shield-checkmark" size={18} color={colors.primary} />
          <Text style={[type.small, { flex: 1, color: colors.primaryDark }]}>
            Nothing reaches the patient until you approve. AI suggestions are drafts, not diagnoses. Every view is logged.
          </Text>
        </Row>
      </Card>
    </Screen>
  );
}

function Review({ s, patientName, onDone }: { s: Suggestion; patientName: string; onDone: () => void }) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const decide = async (decision: 'APPROVED' | 'REJECTED') => {
    setBusy(true);
    try {
      await api.post(`/v1/doctor/suggestions/${s.id}/review`, { decision, note: note.trim() || undefined });
      onDone();
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <SectionLabel right={<Pill text={s.risk.toLowerCase()} tone={riskTone[s.risk]} />}>{`${s.sourceType} · ${patientName} · ${timeAgo(s.createdAt)}`}</SectionLabel>
      {s.summary.map((line) => (
        <Row key={line} style={{ alignItems: 'flex-start', marginBottom: 4 }}>
          <Text style={type.body}>•</Text>
          <Text style={[type.body, { flex: 1 }]}>{line}</Text>
        </Row>
      ))}
      <View style={styles.suggestion}>
        <Ionicons name="sparkles" size={16} color={colors.warning} />
        <Text style={[type.body, { flex: 1 }]}>AI suggests: <Text style={{ fontWeight: '700' }}>{s.suggestion}</Text></Text>
      </View>
      {editing && (
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Your instruction to the patient and family…"
          placeholderTextColor={colors.textFaint}
          multiline
          style={styles.note}
        />
      )}
      <ErrorBanner error={error} />
      <Row style={{ marginTop: space.md }}>
        <Button label={editing ? 'Send & approve' : 'Approve'} icon="checkmark" onPress={() => !busy && decide('APPROVED')} style={{ flex: 1 }} />
        <Button label={editing ? 'Cancel' : 'Edit'} variant="soft" tone="neutral" onPress={() => setEditing((e) => !e)} style={{ flex: 1 }} />
        <Button label="Reject" variant="outline" tone="danger" onPress={() => !busy && decide('REJECTED')} style={{ flex: 1 }} />
      </Row>
    </Card>
  );
}

function PatientRow({ p, active, onPress }: { p: DoctorPatient; active: boolean; onPress: () => void }) {
  const tone = p.risk ? riskTone[p.risk] : 'neutral';
  const barColor = tone === 'danger' ? colors.danger : tone === 'warning' ? colors.warning : tone === 'success' ? colors.success : colors.border;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${p.name}, ${p.risk ?? 'no'} risk. ${p.headline}`}
      onPress={onPress}
      style={[styles.patient, active && { borderColor: colors.primary, borderWidth: 2 }]}
    >
      <View style={[styles.bar, { backgroundColor: barColor }]} />
      <View style={{ flex: 1 }}>
        <Text style={type.h3}>{p.name}{p.age ? ` · ${p.age}` : ''}</Text>
        <Text style={type.small} numberOfLines={1}>{p.headline}</Text>
      </View>
      {p.risk && <Pill text={p.risk[0] + p.risk.slice(1).toLowerCase()} tone={tone} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  patient: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.white,
    borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.md, minHeight: 64,
  },
  bar: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
  suggestion: { flexDirection: 'row', gap: space.sm, alignItems: 'center', backgroundColor: colors.warningSoft, borderRadius: radius.md, padding: space.md, marginTop: space.sm },
  note: {
    marginTop: space.md, minHeight: 70, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    padding: space.md, fontSize: 15, color: colors.text, textAlignVertical: 'top',
  },
});
