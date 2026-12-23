import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useApi } from '@/hooks/useApi';
import type { Notification } from '@/data/types';
import type { ApiError } from '@/services/api';
import { colors, space, type } from '@/theme';
import { Button, Card, Row } from './ui';

/** Shows a load/save error with a retry button. Renders nothing when there is no error. */
export function ErrorBanner({ error, onRetry }: { error: ApiError | Error | null; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <Card tone="danger">
      <Row style={{ alignItems: 'flex-start' }}>
        <Ionicons name="cloud-offline-outline" size={20} color={colors.danger} />
        <Text style={[type.body, { flex: 1 }]}>{error.message}</Text>
      </Row>
      {onRetry && <Button label="Try again" size="sm" tone="danger" variant="soft" onPress={onRetry} style={{ marginTop: space.sm, alignSelf: 'flex-start' }} />}
    </Card>
  );
}

export function EmptyState({ icon, title, hint, action }: { icon: keyof typeof Ionicons.glyphMap; title: string; hint?: string; action?: { label: string; onPress: () => void } }) {
  return (
    <Card style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.xl }}>
      <Ionicons name={icon} size={36} color={colors.textFaint} />
      <Text style={[type.h3, { textAlign: 'center' }]}>{title}</Text>
      {hint && <Text style={[type.small, { textAlign: 'center' }]}>{hint}</Text>}
      {action && <Button label={action.label} size="sm" onPress={action.onPress} style={{ marginTop: space.xs }} />}
    </Card>
  );
}

/** Bell (with unread dot) and profile buttons for screen headers. */
export function HeaderIcons() {
  const router = useRouter();
  const { data } = useApi<Notification[]>('/v1/notifications');
  const unread = data?.some((n) => !n.readAt) ?? false;
  return (
    <Row gap={4}>
      <Pressable accessibilityLabel="Notifications" onPress={() => router.push('/notifications')} hitSlop={8} style={{ padding: 6 }}>
        <Ionicons name="notifications-outline" size={24} color={colors.text} />
        {unread && <View style={{ position: 'absolute', top: 6, right: 6, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.danger }} />}
      </Pressable>
      <Pressable accessibilityLabel="My profile" onPress={() => router.push('/profile')} hitSlop={8} style={{ padding: 6 }}>
        <Ionicons name="person-circle-outline" size={26} color={colors.text} />
      </Pressable>
      <Pressable accessibilityLabel="Settings" onPress={() => router.push('/settings')} hitSlop={8} style={{ padding: 6 }}>
        <Ionicons name="settings-outline" size={24} color={colors.text} />
      </Pressable>
    </Row>
  );
}
