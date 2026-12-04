import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { EmptyState, ErrorBanner } from '@/components/feedback';
import { Screen } from '@/components/Screen';
import { Card, IconBadge, Row, type IconName, type Tone } from '@/components/ui';
import type { Notification } from '@/data/types';
import { useApi } from '@/hooks/useApi';
import { api } from '@/services/api';
import { timeAgo } from '@/services/format';
import { colors, space, type } from '@/theme';

const KIND: Record<string, { icon: IconName; tone: Tone }> = {
  sos: { icon: 'alert-circle', tone: 'danger' },
  sos_location: { icon: 'location', tone: 'danger' },
  sos_resolved: { icon: 'checkmark-circle', tone: 'success' },
  dose_missed: { icon: 'notifications', tone: 'danger' },
  dose_due: { icon: 'medical', tone: 'warning' },
  dose_reminder: { icon: 'medical', tone: 'warning' },
  doctor_advice: { icon: 'medkit', tone: 'primary' },
  family_invite: { icon: 'people', tone: 'info' },
  family_consent: { icon: 'people', tone: 'info' },
  appointment: { icon: 'calendar', tone: 'info' },
};

/** In-app alerts feed. The same alerts are pushed to the phone when Firebase Cloud Messaging is configured. */
export default function Notifications() {
  const router = useRouter();
  const feed = useApi<Notification[]>('/v1/notifications');

  const open = (n: Notification) => {
    if (!n.readAt) {
      api.post(`/v1/notifications/${n.id}/read`).catch(() => {});
      feed.setData((list) => list?.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)) ?? null);
    }
    if (n.kind === 'family_invite' || n.kind.startsWith('dose_missed')) router.push('/family');
  };

  return (
    <Screen
      header={
        <>
          <Pressable accessibilityLabel="Back" onPress={() => router.back()} hitSlop={12}>
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </Pressable>
          <Text style={[type.h2, { flex: 1 }]}>Alerts</Text>
        </>
      }
    >
      <ErrorBanner error={feed.error} onRetry={feed.refresh} />
      {feed.data?.length === 0 && <EmptyState icon="notifications-off-outline" title="No alerts yet" />}
      {feed.data?.map((n) => {
        const k = KIND[n.kind] ?? { icon: 'information-circle' as IconName, tone: 'neutral' as Tone };
        return (
          <Pressable key={n.id} onPress={() => open(n)}>
            <Card style={{ padding: space.md, opacity: n.readAt ? 0.7 : 1 }}>
              <Row style={{ alignItems: 'flex-start' }}>
                <IconBadge icon={k.icon} tone={k.tone} size={36} />
                <View style={{ flex: 1 }}>
                  <Text style={type.h3}>{n.title}</Text>
                  <Text style={type.small}>{n.body}</Text>
                  <Text style={[type.small, { color: colors.textFaint, marginTop: 2 }]}>{timeAgo(n.createdAt)}</Text>
                </View>
                {!n.readAt && <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.danger, marginTop: 6 }} />}
              </Row>
            </Card>
          </Pressable>
        );
      })}
    </Screen>
  );
}
