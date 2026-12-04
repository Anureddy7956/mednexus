import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ErrorBanner } from '@/components/feedback';
import { Screen } from '@/components/Screen';
import { Button, Card, Row, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { api } from '@/services/api';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, type } from '@/theme';

const BLOOD = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** The user's own health card, family doctor and SOS setup. */
export default function Profile() {
  const router = useRouter();
  const { profile, updateProfile, refreshProfile, signOut } = useApp();
  const doctors = useApi<{ id: string; name: string }[]>('/v1/doctors');
  const [name, setName] = useState(profile?.name ?? '');
  const [dob, setDob] = useState(profile?.dateOfBirth?.slice(0, 10) ?? '');
  const [blood, setBlood] = useState(profile?.bloodGroup ?? '');
  const [allergies, setAllergies] = useState(profile?.allergies.join(', ') ?? '');
  const [conditions, setConditions] = useState(profile?.conditions.join(', ') ?? '');
  const [hospital, setHospital] = useState(profile?.trustedHospitalName ?? '');
  const [hospitalPhone, setHospitalPhone] = useState(profile?.trustedHospitalPhone ?? '');
  const [doctorId, setDoctorId] = useState<string | null>(profile?.familyDoctor?.id ?? null);
  const [contacts, setContacts] = useState(() => {
    const c = (profile?.emergencyContacts ?? []).map(({ name: n, phone }) => ({ name: n, phone }));
    while (c.length < 3) c.push({ name: '', phone: '' });
    return c;
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      if (dob && !/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new Error('Date of birth must look like 1958-03-01');
      await updateProfile({
        name: name.trim(),
        ...(dob ? { dateOfBirth: dob } : {}),
        ...(blood ? { bloodGroup: blood } : {}),
        allergies: list(allergies),
        conditions: list(conditions),
        trustedHospitalName: hospital.trim(),
        trustedHospitalPhone: hospitalPhone.trim(),
        familyDoctorId: doctorId,
      });
      await api.put('/v1/me/emergency-contacts', contacts.filter((c) => c.name.trim() && c.phone.trim()));
      await refreshProfile();
      setSaved(true);
    } catch (e) {
      setError(e as Error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      header={
        <>
          <Pressable accessibilityLabel="Back" onPress={() => router.back()} hitSlop={12}>
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </Pressable>
          <Text style={[type.h2, { flex: 1 }]}>My profile</Text>
        </>
      }
    >
      <Text style={type.small}>Signed in as {profile?.phone}{profile?.role === 'DOCTOR' ? ' · Doctor' : ''}</Text>

      <Card style={{ gap: space.sm }}>
        <SectionLabel>About me</SectionLabel>
        <Field label="Name" value={name} onChange={setName} />
        <Field label="Date of birth (YYYY-MM-DD)" value={dob} onChange={setDob} placeholder="1958-03-01" />
        <Text style={type.small}>Blood group</Text>
        <Row style={{ flexWrap: 'wrap' }}>
          {BLOOD.map((b) => (
            <Chip key={b} label={b} active={b === blood} onPress={() => setBlood(b)} />
          ))}
        </Row>
        <Field label="Allergies (comma separated)" value={allergies} onChange={setAllergies} placeholder="Penicillin" />
        <Field label="Conditions (comma separated)" value={conditions} onChange={setConditions} placeholder="BP, Sugar" />
      </Card>

      <Card style={{ gap: space.sm }}>
        <SectionLabel>Family doctor</SectionLabel>
        {doctors.data?.length === 0 && <Text style={type.small}>No verified doctors yet.</Text>}
        <Row style={{ flexWrap: 'wrap' }}>
          {doctors.data?.map((d) => (
            <Chip key={d.id} label={d.name} active={d.id === doctorId} onPress={() => setDoctorId(d.id === doctorId ? null : d.id)} />
          ))}
        </Row>
        <Text style={type.small}>Your family doctor reviews AI suggestions and your reports.</Text>
      </Card>

      <Card style={{ gap: space.sm }}>
        <SectionLabel>SOS setup</SectionLabel>
        <Field label="Trusted hospital" value={hospital} onChange={setHospital} placeholder="City Care Hospital" />
        <Field label="Hospital ambulance number" value={hospitalPhone} onChange={setHospitalPhone} placeholder="108" phone />
        <Text style={[type.small, { marginTop: space.sm }]}>Emergency contacts (called in this order)</Text>
        {contacts.map((c, i) => (
          <Row key={i}>
            <TextInput
              value={c.name}
              onChangeText={(v) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, name: v } : x)))}
              placeholder={`Contact ${i + 1} name`}
              placeholderTextColor={colors.textFaint}
              style={[styles.input, { flex: 1 }]}
            />
            <TextInput
              value={c.phone}
              onChangeText={(v) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, phone: v } : x)))}
              placeholder="Phone"
              keyboardType="phone-pad"
              placeholderTextColor={colors.textFaint}
              style={[styles.input, { flex: 1 }]}
            />
          </Row>
        ))}
      </Card>

      <ErrorBanner error={error} />
      {saved && <Text style={{ color: colors.success, fontWeight: '700', textAlign: 'center' }}>✓ Saved</Text>}
      <Button label={saving ? 'Saving…' : 'Save'} size="lg" onPress={save} />
      <Button label="My medicines" icon="medical-outline" variant="soft" onPress={() => router.push('/medicines')} />
      <Button label="Sign out" tone="danger" variant="outline" onPress={signOut} />
    </Screen>
  );
}

function Field({ label, value, onChange, placeholder, phone }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; phone?: boolean }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={type.small}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.textFaint} keyboardType={phone ? 'phone-pad' : 'default'} style={styles.input} />
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={{ fontWeight: '700', color: active ? colors.primary : colors.textMuted }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space.md, fontSize: 16, color: colors.text, backgroundColor: colors.white },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: 'center', backgroundColor: colors.white },
  chipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
});
