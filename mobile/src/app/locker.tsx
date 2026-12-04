import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { ErrorBanner } from '@/components/feedback';
import { Screen } from '@/components/Screen';
import { Button, Card, Row } from '@/components/ui';
import { api } from '@/services/api';
import { colors, space, type } from '@/theme';

interface Share {
  id: string;
  url: string;
  expiresAt: string;
}

/**
 * Health Locker — the QR is a random, 15-minute link created by the server.
 * It contains no medical data itself, and the doctor sees a read-only page.
 */
export default function Locker() {
  const router = useRouter();
  const [share, setShare] = useState<Share | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const create = useCallback(async () => {
    try {
      setShare(await api.post<Share>('/v1/locker/share', {}));
      setError(null);
    } catch (e) {
      setError(e as Error);
    }
  }, []);

  useEffect(() => {
    api.post<Share>('/v1/locker/share', {}).then(setShare, (e: Error) => setError(e));
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const revoke = async () => {
    if (!share) return;
    await api.post(`/v1/locker/share/${share.id}/revoke`).catch(() => {});
    setShare(null);
  };

  const secondsLeft = share ? Math.max(0, Math.floor((new Date(share.expiresAt).getTime() - now) / 1000)) : 0;
  const expired = !!share && secondsLeft === 0;

  return (
    <Screen
      header={
        <>
          <Text style={type.h2}>Health locker</Text>
          <Pressable accessibilityLabel="Close" onPress={() => router.back()} hitSlop={12}>
            <Ionicons name="close" size={28} color={colors.text} />
          </Pressable>
        </>
      }
    >
      <ErrorBanner error={error} onRetry={create} />
      <Card style={{ alignItems: 'center', gap: space.md }}>
        {share ? (
          <View style={{ opacity: expired ? 0.15 : 1 }}>
            <QRCode value={share.url} size={210} color={colors.text} backgroundColor={colors.white} />
          </View>
        ) : (
          !error && <ActivityIndicator size="large" color={colors.primary} style={{ height: 210 }} />
        )}
        {share && (
          <Text style={type.h3}>
            {expired ? 'QR expired' : `Valid for ${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`}
          </Text>
        )}
        <Text style={[type.small, { textAlign: 'center' }]}>Show this to a doctor or hospital. They see your medicines, allergies and reports, read-only, until the timer ends.</Text>
        <Row>
          <Button label="New QR" icon="refresh" variant="soft" onPress={create} />
          {share && !expired && <Button label="Stop sharing" tone="danger" variant="soft" onPress={revoke} />}
        </Row>
      </Card>
      <Row style={{ paddingHorizontal: space.sm }}>
        <Ionicons name="lock-closed" size={16} color={colors.primary} />
        <Text style={[type.small, { flex: 1 }]}>Every time the link is opened it is recorded in your access log.</Text>
      </Row>
    </Screen>
  );
}
