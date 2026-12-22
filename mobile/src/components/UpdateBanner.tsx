import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { applyUpdateNow, type UpdateState } from '@/services/appUpdate';
import type { UiMode } from '@/state/uiMode';
import { colors, radius, space } from '@/theme';

/** Smart Mode only. Simple Mode never shows update UI (the elder never sees "update"). */
export function UpdateBanner({ state, mode }: { state: UpdateState; mode: UiMode }) {
  const insets = useSafeAreaInsets();
  if (mode !== 'SMART') return null;

  let label: string | null = null;
  let onPress: (() => void) | null = null;
  if (state.nativeAvailable && state.apkUrl) {
    const url = state.apkUrl;
    label = 'Update available · Download';
    onPress = () => void Linking.openURL(url);
  } else if (state.otaReady) {
    label = 'New version ready · Restart';
    onPress = () => void applyUpdateNow();
  }
  if (!label || !onPress) return null;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + 72 }]}>
      <Pressable accessibilityRole="button" onPress={onPress} style={styles.pill}>
        <Text style={styles.text}>{label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    backgroundColor: colors.primaryDark,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  text: { color: colors.white, fontSize: 13, fontWeight: '700' },
});
