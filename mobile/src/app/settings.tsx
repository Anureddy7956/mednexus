import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LanguagePicker } from '@/components/LanguagePicker';
import { Screen } from '@/components/Screen';
import { Card, type IconName } from '@/components/ui';
import type { Mode } from '@/services/deviceMode';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, type } from '@/theme';

/** Family settings for this phone, reached from the gear (long-press + PIN in Simple mode). */
export default function Settings() {
  const router = useRouter();
  const { t, mode, setMode, signOut } = useApp();

  const choose = (m: Mode) => {
    setMode(m);
    router.replace('/');
  };

  const link = (icon: IconName, label: string, onPress: () => void, danger = false) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={24} color={danger ? colors.danger : colors.text} />
      <Text style={[type.body, { flex: 1, fontWeight: '600' }, danger && { color: colors.danger }]}>{label}</Text>
      {!danger && <Ionicons name="chevron-forward" size={20} color={colors.textFaint} />}
    </Pressable>
  );

  return (
    <Screen
      header={
        <Pressable accessibilityRole="button" accessibilityLabel={t('done')} onPress={() => router.back()} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons name="close" size={28} color={colors.text} />
        </Pressable>
      }
    >
      <Text style={type.h1}>{t('settings')}</Text>

      <Card>
        {(['SIMPLE', 'SMART'] as const).map((m) => {
          const active = mode === m;
          return (
            <Pressable
              key={m}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => choose(m)}
              style={[styles.mode, active && styles.modeActive]}
            >
              <Ionicons name={m === 'SIMPLE' ? 'mic-circle' : 'grid'} size={30} color={active ? colors.primary : colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={[type.h3, active && { color: colors.primary }]}>{m === 'SIMPLE' ? t('simpleMode') : t('smartMode')}</Text>
                <Text style={type.small}>{m === 'SIMPLE' ? t('simpleModeHint') : t('smartModeHint')}</Text>
              </View>
              {active && <Ionicons name="checkmark-circle" size={26} color={colors.primary} />}
            </Pressable>
          );
        })}
      </Card>

      <Card>
        <View style={styles.link}>
          <Ionicons name="language" size={24} color={colors.text} />
          <Text style={[type.body, { flex: 1, fontWeight: '600' }]}>{t('language')}</Text>
          <LanguagePicker />
        </View>
        {link('medical', t('manageMedicines'), () => router.push('/medicines'))}
        {link('id-card', t('profileAndCard'), () => router.push('/profile'))}
      </Card>

      <Card>{link('log-out-outline', t('signOut'), () => void signOut(), true)}</Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  mode: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.lg, borderWidth: 2, borderColor: 'transparent' },
  modeActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  link: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
});
