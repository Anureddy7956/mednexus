import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { EmptyState, ErrorBanner } from '@/components/feedback';
import { TrendChart } from '@/components/TrendChart';
import { Button, Card, Pill, Row, SectionLabel } from '@/components/ui';
import type { Appointment, Dose, Metric, TimelineEvent } from '@/data/types';
import { useApi } from '@/hooks/useApi';
import { api } from '@/services/api';
import { formatDay, formatWhen } from '@/services/format';
import { useApp } from '@/state/AppContext';
import { colors, space, type } from '@/theme';

export function DashboardView() {
  const router = useRouter();
  const { profile } = useApp();
  const appts = useApi<Appointment[]>('/v1/appointments');
  const doses = useApi<Dose[]>('/v1/medicines/today');
  const sugar = useApi<Metric>('/v1/metrics?type=FASTING_SUGAR');
  const timeline = useApi<TimelineEvent[]>('/v1/timeline');
  const [error, setError] = useState<Error | null>(null);

  const refreshAll = async () => {
    await Promise.all([appts.refresh(), doses.refresh(), sugar.refresh(), timeline.refresh()]);
  };
  const loadError = appts.error ?? doses.error ?? sugar.error ?? timeline.error;
  const next = appts.data?.[0];

  const toggle = async (d: Dose) => {
    try {
      doses.setData(await api.post<Dose[]>(`/v1/medicines/${d.medicineId}/doses`, { scheduledFor: d.scheduledFor, taken: d.state !== 'TAKEN' }));
    } catch (e) {
      setError(e as Error);
    }
  };

  const book = async () => {
    try {
      await api.post('/v1/appointments', {});
      appts.refresh();
    } catch (e) {
      setError(e as Error);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={{ gap: space.md, paddingVertical: space.md }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={false} onRefresh={refreshAll} />}
    >
      <Text style={type.h1}>Hi, {profile?.name.split(' ')[0]} 👋</Text>
      <ErrorBanner error={loadError} onRetry={refreshAll} />
      <ErrorBanner error={error} />

      <Card>
        <SectionLabel right={next ? <Pill text="Booked" tone="success" /> : undefined}>Next appointment</SectionLabel>
        {next ? (
          <>
            <Text style={type.h3}>{next.doctor.name} · Family doctor</Text>
            <Text style={type.small}>{formatWhen(next.startsAt)} · Token #{next.token}</Text>
          </>
        ) : profile?.familyDoctor ? (
          <Button label={`Book ${profile.familyDoctor.name}`} icon="calendar-outline" variant="soft" onPress={book} />
        ) : (
          <Button label="Choose your family doctor" icon="person-add-outline" variant="soft" onPress={() => router.push('/profile')} />
        )}
      </Card>

      <Card>
        <SectionLabel right={<Pressable onPress={() => router.push('/medicines')} hitSlop={8}><Text style={{ color: colors.primary, fontWeight: '700' }}>Manage</Text></Pressable>}>
          Today’s medicines
        </SectionLabel>
        {doses.data?.length === 0 && <Text style={type.small}>No medicines added.</Text>}
        {doses.data?.map((d) => (
          <Pressable
            key={`${d.medicineId}-${d.time}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: d.state === 'TAKEN' }}
            accessibilityLabel={`${d.name}, ${d.clock}`}
            onPress={() => toggle(d)}
            style={styles.medRow}
          >
            <Ionicons name={d.state === 'TAKEN' ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={d.state === 'TAKEN' ? colors.success : colors.textFaint} />
            <Text style={[type.body, { flex: 1 }]} numberOfLines={1}>{d.name} · {d.part}</Text>
            {d.state === 'TAKEN' ? (
              <Text style={{ color: colors.success, fontWeight: '700' }}>taken</Text>
            ) : d.state === 'MISSED' ? (
              <Pill text="missed" tone="danger" />
            ) : (
              <Text style={type.small}>{d.clock}</Text>
            )}
          </Pressable>
        ))}
      </Card>

      <Card>
        <SectionLabel right={sugar.data?.changePct ? <Pill text={sugar.data.changePct > 0 ? 'Rising' : 'Falling'} tone={sugar.data.changePct > 0 ? 'warning' : 'success'} /> : undefined}>
          Fasting sugar · 3 months
        </SectionLabel>
        {sugar.data && sugar.data.points.length >= 2 ? (
          <>
            <TrendChart data={sugar.data.points.map((p) => p.value)} />
            <Text style={[type.small, { marginTop: space.sm }]}>
              Latest {sugar.data.points[sugar.data.points.length - 1].value} {sugar.data.unit}
              {sugar.data.changePct != null ? ` · ${sugar.data.changePct > 0 ? 'up' : 'down'} ${Math.abs(sugar.data.changePct)}%` : ''}
            </Text>
          </>
        ) : (
          <Text style={type.small}>Scan your sugar reports with the camera to build this trend.</Text>
        )}
      </Card>

      <Card>
        <SectionLabel>Health timeline</SectionLabel>
        {timeline.data?.length === 0 && <Text style={type.small}>Reports, visits and doctor advice will appear here.</Text>}
        {timeline.data?.map((e) => (
          <Row key={e.id} style={styles.tlRow}>
            <View style={styles.tlDot} />
            <Text style={[type.body, { width: 56, fontWeight: '700' }]}>{formatDay(e.at)}</Text>
            <Text style={[type.body, { flex: 1 }]} numberOfLines={1}>{e.title}</Text>
            <Pill text={e.tag.text} tone={e.tag.tone} />
          </Row>
        ))}
      </Card>

      {!profile?.emergencyContacts.length && (
        <EmptyState icon="heart-outline" title="Set up SOS" hint="Add a trusted hospital and emergency contacts." action={{ label: 'Set up', onPress: () => router.push('/profile') }} />
      )}

      <Row gap={space.md}>
        <Button label="Health locker · QR" icon="qr-code-outline" tone="info" variant="soft" onPress={() => router.push('/locker')} style={{ flex: 1 }} />
        <Button label="SOS setup" icon="heart-outline" tone="danger" variant="soft" onPress={() => router.push('/profile')} style={{ flex: 1 }} />
      </Row>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  medRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  tlRow: { minHeight: 36 },
  tlDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
});
