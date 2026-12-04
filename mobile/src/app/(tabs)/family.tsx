import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { EmptyState, ErrorBanner } from '@/components/feedback';
import { Screen } from '@/components/Screen';
import { Button, Card, IconBadge, Pill, Row, SectionLabel, SOSChip, type IconName, type Tone } from '@/components/ui';
import type { FamilyLink, FamilyOverview } from '@/data/types';
import { useApi } from '@/hooks/useApi';
import { api } from '@/services/api';
import { callNumber } from '@/services/emergency';
import { ageFrom, formatClock, timeAgo } from '@/services/format';
import { colors, radius, space, type } from '@/theme';

const AVATAR = [colors.primary, colors.purple, colors.info, colors.warning];

/** Family Hub — a son/daughter manages parents' care, only after the parent consents. */
export default function FamilyHub() {
  const router = useRouter();
  const family = useApi<{ caring: FamilyLink[]; caredBy: FamilyLink[] }>('/v1/family');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const caring = family.data?.caring ?? [];
  const requests = family.data?.caredBy.filter((l) => l.status === 'PENDING') ?? [];
  const selected = caring.find((l) => l.patientId === selectedId) ?? caring.find((l) => l.status === 'ACCEPTED') ?? caring[0];
  const overview = useApi<FamilyOverview>(selected?.status === 'ACCEPTED' ? `/v1/family/${selected.patientId}/overview` : null);

  const decide = async (link: FamilyLink, decision: 'accept' | 'revoke') => {
    try {
      await api.post(`/v1/family/links/${link.id}/${decision}`);
      family.refresh();
    } catch (e) {
      setError(e as Error);
    }
  };

  const remind = async (medicine: string) => {
    if (!selected) return;
    try {
      await api.post(`/v1/family/${selected.patientId}/remind`, { medicine });
      Alert.alert('Reminder sent', `${selected.patient?.name} will get a reminder now.`);
    } catch (e) {
      setError(e as Error);
    }
  };

  return (
    <Screen header={<><Text style={type.h2}>Family Hub</Text><SOSChip /></>}>
      <ErrorBanner error={family.error} onRetry={family.refresh} />
      <ErrorBanner error={error} />

      {requests.map((r) => (
        <Card key={r.id} tone="info">
          <Text style={type.h3}>{r.caregiver?.name} wants to help manage your health</Text>
          <Text style={type.small}>They will see your medicines, reports and alerts. You can stop this any time.</Text>
          <Row style={{ marginTop: space.md }}>
            <Button label="Allow" icon="checkmark" onPress={() => decide(r, 'accept')} style={{ flex: 1 }} />
            <Button label="Decline" tone="neutral" variant="soft" onPress={() => decide(r, 'revoke')} style={{ flex: 1 }} />
          </Row>
        </Card>
      ))}

      {caring.length > 0 && (
        <View style={styles.members}>
          {caring.map((l, i) => {
            const active = l.id === selected?.id;
            const color = AVATAR[i % AVATAR.length];
            return (
              <Pressable
                key={l.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setSelectedId(l.patientId)}
                style={[styles.member, active && { borderColor: color, backgroundColor: colors.primarySoft }]}
              >
                <View style={[styles.avatar, { backgroundColor: color }]}>
                  <Text style={styles.avatarText}>{l.patient?.name[0] ?? '?'}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={type.h3} numberOfLines={1}>{l.patient?.name}</Text>
                  <Text style={type.small} numberOfLines={1}>
                    {l.status === 'PENDING' ? 'waiting for consent' : [ageFrom(l.patient?.dateOfBirth ?? null), ...(l.patient?.conditions ?? [])].filter(Boolean).join(' · ') || l.relation}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {caring.length === 0 && !inviting && family.data && (
        <EmptyState icon="people-outline" title="Help a parent with their health" hint="Add your mother or father by phone number. They accept on their phone." action={{ label: 'Add family member', onPress: () => setInviting(true) }} />
      )}

      {inviting && (
        <InviteForm
          onDone={() => {
            setInviting(false);
            family.refresh();
          }}
          onCancel={() => setInviting(false)}
        />
      )}

      {selected?.status === 'PENDING' && (
        <Card tone="warning">
          <Text style={type.body}>Waiting for {selected.patient?.name} to allow access on their phone. Ask them to open MedNexus and tap “Allow”.</Text>
        </Card>
      )}

      {overview.data && selected && <Overview o={overview.data} onRemind={remind} patientId={selected.patientId} />}
      <ErrorBanner error={overview.error} onRetry={overview.refresh} />

      {caring.length > 0 && !inviting && <Button label="Add another family member" icon="person-add-outline" variant="soft" onPress={() => setInviting(true)} />}

      {selected?.status === 'ACCEPTED' && (
        <Row>
          <Button label="Medicines" icon="medical-outline" variant="outline" onPress={() => router.push({ pathname: '/medicines', params: { patientId: selected.patientId } })} style={{ flex: 1 }} />
          <Button label="Scan report" icon="camera-outline" variant="outline" onPress={() => router.push({ pathname: '/camera', params: { patientId: selected.patientId } })} style={{ flex: 1 }} />
        </Row>
      )}

      <Card tone="info">
        <Row>
          <Ionicons name="lock-closed" size={18} color={colors.info} />
          <Text style={[type.small, { flex: 1, color: colors.info }]}>You only see a family member’s records after they allow it. They can withdraw consent any time.</Text>
        </Row>
      </Card>
    </Screen>
  );
}

function Overview({ o, onRemind, patientId }: { o: FamilyOverview; onRemind: (m: string) => void; patientId: string }) {
  const name = o.patient.name.split(' ')[0];
  const missedToday = o.doses.filter((d) => d.state === 'MISSED');
  const setup: { icon: IconName; tone: Tone; title: string; detail: string | null }[] = [
    { icon: 'medkit-outline', tone: 'primary', title: 'Family doctor', detail: o.setup.familyDoctor },
    { icon: 'call-outline', tone: 'danger', title: 'Trusted hospital', detail: o.setup.trustedHospital },
    { icon: 'people-outline', tone: 'purple', title: 'Emergency contacts', detail: o.setup.emergencyContacts.join(' → ') || null },
    { icon: 'medical-outline', tone: 'primary', title: 'Medicines', detail: o.setup.medicines ? `${o.setup.medicines} added` : null },
  ];

  return (
    <View style={{ gap: space.md }} key={patientId}>
      {missedToday.map((d) => (
        <Card key={`${d.medicineId}-${d.time}`} tone="danger">
          <Row style={{ alignItems: 'flex-start' }}>
            <IconBadge icon="notifications-outline" tone="danger" size={36} />
            <View style={{ flex: 1 }}>
              <Text style={type.h3}>Missed {formatClock(new Date(d.scheduledFor))} {d.name}</Text>
              <Text style={type.small}>{name} has not marked it as taken.</Text>
            </View>
          </Row>
          <Row style={{ marginTop: space.md }}>
            <Button label={`Call ${name}`} tone="danger" icon="call" onPress={() => callNumber(o.patient.phone)} style={{ flex: 1 }} />
            <Button label="Remind again" tone="neutral" variant="soft" onPress={() => onRemind(d.name)} style={{ flex: 1 }} />
          </Row>
        </Card>
      ))}

      {o.checks.map((c) => (
        <Card key={c.id} tone={c.risk === 'CRITICAL' ? 'danger' : 'warning'}>
          <Row style={{ alignItems: 'flex-start' }}>
            <IconBadge icon="fitness-outline" tone={c.risk === 'CRITICAL' ? 'danger' : 'warning'} size={36} />
            <View style={{ flex: 1 }}>
              <Text style={type.h3} numberOfLines={2}>{c.summary[0]}</Text>
              <Text style={type.small}>{c.status === 'APPROVED' ? `Doctor: ${c.doctorNote || c.suggestion}` : 'Waiting for doctor review'} · {timeAgo(c.createdAt)}</Text>
            </View>
          </Row>
        </Card>
      ))}

      {missedToday.length === 0 && o.checks.length === 0 && (
        <Card tone="success">
          <Row>
            <Ionicons name="checkmark-circle" size={22} color={colors.success} />
            <Text style={type.body}>All good for {name} today.</Text>
          </Row>
        </Card>
      )}

      <SectionLabel>{`Set up once for ${name}`}</SectionLabel>
      {setup.map((s) => (
        <Card key={s.title} style={styles.setupRow}>
          <IconBadge icon={s.icon} tone={s.tone} size={36} />
          <View style={{ flex: 1 }}>
            <Text style={type.h3}>{s.title}</Text>
            <Text style={type.small}>{s.detail ?? 'Not set up yet'}</Text>
          </View>
          {s.detail ? <Ionicons name="checkmark" size={22} color={colors.success} /> : <Pill text="to do" tone="warning" />}
        </Card>
      ))}
    </View>
  );
}

function InviteForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [phone, setPhone] = useState('+91');
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('Mother');
  const [error, setError] = useState<Error | null>(null);

  const submit = async () => {
    try {
      await api.post('/v1/family/invite', { phone, relation, name: name || undefined });
      onDone();
    } catch (e) {
      setError(e as Error);
    }
  };

  return (
    <Card style={{ gap: space.sm }}>
      <Text style={type.h3}>Add a family member</Text>
      <TextInput value={name} onChangeText={setName} placeholder="Their name" placeholderTextColor={colors.textFaint} style={styles.input} />
      <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="Their mobile number" placeholderTextColor={colors.textFaint} style={styles.input} />
      <Row style={{ flexWrap: 'wrap' }}>
        {['Mother', 'Father', 'Grandparent', 'Spouse', 'Other'].map((r) => (
          <Pressable key={r} onPress={() => setRelation(r)} style={[styles.chip, r === relation && styles.chipActive]}>
            <Text style={{ fontWeight: '700', color: r === relation ? colors.primary : colors.textMuted }}>{r}</Text>
          </Pressable>
        ))}
      </Row>
      <ErrorBanner error={error} />
      <Row>
        <Button label="Send request" onPress={submit} style={{ flex: 1 }} />
        <Button label="Cancel" tone="neutral" variant="soft" onPress={onCancel} style={{ flex: 1 }} />
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  members: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  member: {
    flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md,
    borderRadius: radius.lg, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.white, minHeight: 64,
  },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.white, fontWeight: '800', fontSize: 18 },
  setupRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space.md, fontSize: 16, color: colors.text },
  chip: { minHeight: 36, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  chipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
});
