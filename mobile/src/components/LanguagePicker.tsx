import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { LANGUAGES } from '@/i18n';
import { useApp } from '@/state/AppContext';
import { colors, radius, space, TOUCH } from '@/theme';
import { tap } from './ui';

/** Compact chip that opens a large, easy-to-tap language sheet. */
export function LanguagePicker() {
  const { lang, setLang } = useApp();
  const [open, setOpen] = useState(false);
  const current = LANGUAGES.find((l) => l.code === lang)!;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Language: ${current.label}. Tap to change`}
        onPress={() => setOpen(true)}
        hitSlop={8}
        style={styles.chip}
      >
        <Text style={styles.chipText}>{current.label}</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <View style={styles.sheet}>
            {LANGUAGES.map((l) => {
              const active = l.code === lang;
              return (
                <Pressable
                  key={l.code}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    tap();
                    setLang(l.code);
                    setOpen(false);
                  }}
                  style={[styles.option, active && styles.optionActive]}
                >
                  <Text style={[styles.optionText, active && { color: colors.white }]}>{l.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  chip: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  chipText: { color: colors.white, fontWeight: '700', fontSize: 13 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: space.xl },
  sheet: { backgroundColor: colors.white, borderRadius: radius.xl, padding: space.md, gap: space.sm },
  option: {
    minHeight: TOUCH + 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  optionText: { fontSize: 20, fontWeight: '700', color: colors.text },
});
