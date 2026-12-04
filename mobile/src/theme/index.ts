import { Platform, TextStyle } from 'react-native';

export const colors = {
  primary: '#0F766E',
  primaryDark: '#0B5D57',
  primarySoft: '#E6F4F1',
  primaryRing: '#CDEBE5',
  bg: '#F6F8F7',
  card: '#FFFFFF',
  border: '#E5EAE8',
  text: '#0F1A17',
  textMuted: '#5B6B66',
  textFaint: '#8A9893',
  danger: '#DC2626',
  dangerSoft: '#FDECEC',
  warning: '#D97706',
  warningSoft: '#FEF5E7',
  success: '#16A34A',
  successSoft: '#E8F7EE',
  info: '#2563EB',
  infoSoft: '#EAF1FE',
  purple: '#7C3AED',
  purpleSoft: '#F1EBFE',
  white: '#FFFFFF',
} as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const type: Record<'h1' | 'h2' | 'h3' | 'body' | 'small' | 'label', TextStyle> = {
  h1: { fontSize: 26, fontWeight: '800', color: colors.text },
  h2: { fontSize: 20, fontWeight: '700', color: colors.text },
  h3: { fontSize: 16, fontWeight: '700', color: colors.text },
  body: { fontSize: 15, color: colors.text, lineHeight: 21 },
  small: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
};

export const shadow = Platform.select({
  ios: { shadowColor: '#0F1A17', shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  android: { elevation: 2 },
  default: { boxShadow: '0 3px 10px rgba(15,26,23,0.06)' },
}) as object;

/** Minimum touch target (Apple HIG 44pt, Material 48dp). */
export const TOUCH = 48;
