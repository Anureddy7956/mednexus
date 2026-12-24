import type { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import type { Dose } from '@/data/types';
import { fill, type TKey } from '@/i18n';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** The tablet to show now: a late or due one first, then the next upcoming; null when all are taken. */
export function nextDose(doses: Dose[]): Dose | null {
  return (
    doses.find((d) => d.state === 'MISSED') ??
    doses.find((d) => d.state === 'DUE') ??
    doses.find((d) => d.state === 'UPCOMING') ??
    null
  );
}

/**
 * Words for a tablet that someone who can't read English still recognises: what it is for
 * ("BP tablet") or the time of day ("night tablet"), plus a sun/moon icon. Never the drug
 * name, dose or clock digits (PRODUCT-DESIGN §2).
 */
export function tabletWords(d: Dose, t: (k: TKey) => string): { tablet: string; part: string; icon: IconName; iconColor: string } {
  const byPart = { morning: t('morningTablet'), afternoon: t('afternoonTablet'), night: t('nightTablet') }[d.part];
  const part = { morning: t('partMorning'), afternoon: t('partAfternoon'), night: t('partNight') }[d.part];
  const purpose = d.purpose?.trim();
  return {
    tablet: purpose ? fill(t('purposeTablet'), { purpose }) : byPart,
    part,
    icon: d.part === 'morning' ? 'sunny' : d.part === 'afternoon' ? 'partly-sunny' : 'moon',
    iconColor: d.part === 'night' ? '#4F46E5' : '#D97706',
  };
}
