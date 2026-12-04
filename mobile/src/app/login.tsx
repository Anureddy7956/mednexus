import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { LanguagePicker } from '@/components/LanguagePicker';
import { Screen } from '@/components/Screen';
import { Button, Card } from '@/components/ui';
import { API_URL } from '@/services/api';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, type } from '@/theme';

export default function Login() {
  const { signIn } = useApp();
  const [phone, setPhone] = useState('+91');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await signIn(phone.trim(), name.trim() || undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen header={<><View /><LanguagePicker /></>} contentStyle={{ paddingTop: space.xl }}>
        <View style={styles.logo}>
          <Ionicons name="heart" size={36} color={colors.white} />
        </View>
        <Text style={[type.h1, { textAlign: 'center' }]}>MedNexus</Text>
        <Text style={[type.small, { textAlign: 'center' }]}>One app for every user</Text>

        <Card style={{ gap: space.md, marginTop: space.lg }}>
          <Text style={type.label}>Mobile number</Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            style={styles.input}
            accessibilityLabel="Mobile number"
          />
          <Text style={type.label}>Your name (first time only)</Text>
          <TextInput value={name} onChangeText={setName} style={styles.input} placeholder="e.g. Lakshmamma" placeholderTextColor={colors.textFaint} />
          {error && <Text style={{ color: colors.danger }}>{error}</Text>}
          <Button label={busy ? 'Signing in…' : 'Continue'} size="lg" onPress={submit} />
        </Card>

        <Card tone="warning">
          <Text style={type.small}>
            Development sign-in: no OTP yet. Production uses Firebase phone OTP. Server: {API_URL || 'not set'}
          </Text>
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  logo: {
    width: 72, height: 72, borderRadius: 20, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'center',
  },
  input: {
    minHeight: 52, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    paddingHorizontal: space.md, fontSize: 18, color: colors.text, backgroundColor: colors.white,
  },
});
