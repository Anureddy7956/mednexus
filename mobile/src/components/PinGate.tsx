import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { checkPin, hasPin, setPin } from '@/services/deviceMode';
import { useApp } from '@/state/AppContext';
import { colors, radius, space } from '@/theme';
import { tap } from './ui';

type Step = 'loading' | 'enter' | 'create' | 'confirm';

/**
 * Family-only gate on the elder's phone: a 4-digit PIN. The first time, the family sets it.
 * Mic, camera and SOS are never behind it; only settings are.
 */
export function PinGate({ onUnlock, onClose }: { onUnlock: () => void; onClose: () => void }) {
  const { t } = useApp();
  // Mounted fresh each time it opens (see the caller), so state starts clean.
  const [step, setStep] = useState<Step>('loading');
  const [digits, setDigits] = useState('');
  const [first, setFirst] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    hasPin().then((has) => setStep(has ? 'enter' : 'create'));
  }, []);

  const submit = async (pin: string) => {
    if (step === 'enter') {
      if (await checkPin(pin)) onUnlock();
      else {
        setError(t('wrongPin'));
        setDigits('');
      }
    } else if (step === 'create') {
      setFirst(pin);
      setDigits('');
      setStep('confirm');
    } else if (step === 'confirm') {
      if (pin === first) {
        await setPin(pin);
        onUnlock();
      } else {
        setError(t('wrongPin'));
        setDigits('');
        setStep('create');
      }
    }
  };

  const press = (d: string) => {
    tap();
    setError('');
    const next = (digits + d).slice(0, 4);
    setDigits(next);
    if (next.length === 4) void submit(next);
  };

  const title = step === 'enter' ? t('enterPin') : t('setPin');
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.label}>{t('familyOnly')}</Text>
          <Text style={styles.title}>{title}</Text>
          <View style={styles.dots} accessibilityLabel={`${digits.length} of 4`}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={[styles.dot, i < digits.length && styles.dotOn, step === 'confirm' && i < digits.length && { backgroundColor: colors.success }]} />
            ))}
          </View>
          <Text style={styles.error}>{error}</Text>
          <View style={styles.pad}>
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) =>
              k === '' ? (
                <View key={i} style={styles.key} />
              ) : (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  accessibilityLabel={k === '⌫' ? 'Delete' : k}
                  onPress={() => (k === '⌫' ? setDigits(digits.slice(0, -1)) : press(k))}
                  style={({ pressed }) => [styles.key, styles.keyBtn, pressed && { backgroundColor: colors.primarySoft }]}
                >
                  {k === '⌫' ? <Ionicons name="backspace-outline" size={26} color={colors.text} /> : <Text style={styles.keyText}>{k}</Text>}
                </Pressable>
              ),
            )}
          </View>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.close} hitSlop={8}>
            <Text style={styles.closeText}>{t('cancel')}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: space.lg },
  sheet: { backgroundColor: colors.white, borderRadius: radius.xl, padding: space.xl, alignItems: 'center' },
  label: { fontSize: 13, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.5 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text, marginTop: 4, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: space.lg, marginTop: space.xl },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.primary },
  dotOn: { backgroundColor: colors.primary },
  error: { color: colors.danger, fontWeight: '700', minHeight: 22, marginTop: space.sm },
  pad: { flexDirection: 'row', flexWrap: 'wrap', width: 270, justifyContent: 'center', marginTop: space.sm },
  key: { width: 80, height: 64, margin: 5 },
  keyBtn: { borderRadius: radius.lg, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  keyText: { fontSize: 26, fontWeight: '700', color: colors.text },
  close: { marginTop: space.md, padding: space.sm },
  closeText: { fontSize: 16, fontWeight: '700', color: colors.textMuted },
});
