import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius, shadow, space, TOUCH, type } from '@/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export type Tone = 'primary' | 'success' | 'danger' | 'warning' | 'info' | 'neutral' | 'purple';

const toneMap: Record<Tone, { fg: string; bg: string }> = {
  primary: { fg: colors.primary, bg: colors.primarySoft },
  success: { fg: colors.success, bg: colors.successSoft },
  danger: { fg: colors.danger, bg: colors.dangerSoft },
  warning: { fg: colors.warning, bg: colors.warningSoft },
  info: { fg: colors.info, bg: colors.infoSoft },
  purple: { fg: colors.purple, bg: colors.purpleSoft },
  neutral: { fg: colors.textMuted, bg: '#EEF2F1' },
};
export const toneColors = (t: Tone) => toneMap[t];

export const tap = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
};

export function Card({ children, style, tone }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: Tone }) {
  return (
    <View
      style={[
        styles.card,
        tone && { backgroundColor: toneMap[tone].bg, borderColor: 'transparent' },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Pill({ text, tone = 'neutral', icon }: { text: string; tone?: Tone; icon?: IconName }) {
  const c = toneMap[tone];
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]}>
      {icon && <Ionicons name={icon} size={12} color={c.fg} />}
      <Text style={[styles.pillText, { color: c.fg }]}>{text}</Text>
    </View>
  );
}

export function Button({
  label, onPress, tone = 'primary', variant = 'solid', icon, size = 'md', style, accessibilityHint, textColor,
}: {
  label: string;
  onPress: () => void;
  tone?: Tone;
  variant?: 'solid' | 'soft' | 'outline';
  icon?: IconName;
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
  textColor?: string;
}) {
  const c = toneMap[tone];
  const bg = variant === 'solid' ? c.fg : variant === 'soft' ? c.bg : 'transparent';
  const fg = textColor ?? (variant === 'solid' ? colors.white : c.fg);
  const h = size === 'sm' ? 38 : size === 'lg' ? 60 : TOUCH;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      onPress={() => {
        tap();
        onPress();
      }}
      hitSlop={size === 'sm' ? 6 : 0}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, minHeight: h, opacity: pressed ? 0.75 : 1 },
        variant === 'outline' && { borderWidth: 1.5, borderColor: c.fg },
        style,
      ]}
    >
      {icon && <Ionicons name={icon} size={size === 'lg' ? 22 : 17} color={fg} />}
      <Text style={[styles.btnText, { color: fg, fontSize: size === 'sm' ? 13 : size === 'lg' ? 18 : 15 }]}>{label}</Text>
    </Pressable>
  );
}

export function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={styles.sectionRow}>
      <Text style={type.label}>{children}</Text>
      {right}
    </View>
  );
}

export function IconBadge({ icon, tone = 'primary', size = 40 }: { icon: IconName; tone?: Tone; size?: number }) {
  const c = toneMap[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 3, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={size * 0.5} color={c.fg} />
    </View>
  );
}

export function SOSChip() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Emergency SOS"
      onPress={() => {
        tap();
        router.push('/sos');
      }}
      hitSlop={10}
      style={styles.sosChip}
    >
      <Text style={styles.sosChipText}>SOS</Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options, value, onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.seg} accessibilityRole="tablist">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={[styles.segItem, active && styles.segActive]}
          >
            <Text style={[styles.segText, active && { color: colors.text }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Row({ children, style, gap = space.sm }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    ...shadow,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  pillText: { fontSize: 12, fontWeight: '700' },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
  },
  btnText: { fontWeight: '700' },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm },
  sosChip: {
    backgroundColor: colors.danger,
    paddingHorizontal: 12,
    height: 32,
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
  sosChipText: { color: colors.white, fontWeight: '800', fontSize: 13, letterSpacing: 0.5 },
  seg: {
    flexDirection: 'row',
    backgroundColor: '#EDF1F0',
    borderRadius: radius.md,
    padding: 3,
  },
  segItem: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm + 2 },
  segActive: { backgroundColor: colors.white, ...shadow },
  segText: { fontSize: 14, fontWeight: '700', color: colors.textMuted },
});
