import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import { Platform } from 'react-native';
import type { Dose, Medicine } from '@/data/types';
import { fill, type TKey } from '@/i18n';
import { tabletWords } from './simpleHome';

/**
 * Medicine reminders scheduled on the phone itself, so they ring with no internet
 * (PRODUCT-DESIGN §2 "Reminders for someone who can't read").
 * Each dose gets a reminder at its time plus repeats at +10 and +20 minutes; repeats are
 * dropped for doses already taken. Planned 3 days ahead and re-planned whenever the app
 * opens or a dose changes.
 */
export const CHANNEL = 'doses';
export const DAYS_AHEAD = 3;
export const REPEATS_MIN = [0, 10, 20];
const IST_OFFSET_MIN = 330; // medicine times are IST "HH:mm", like the server

export interface PlannedReminder {
  at: Date;
  medicineId: string;
  time: string;
  repeat: number; // 0 = first ring, 1 = +10 min, 2 = +20 min
  title: string;
  body: string;
}

/** Start of the IST day containing `now`, as a UTC instant. */
function istDayStart(now: Date): number {
  const shifted = new Date(now.getTime() + IST_OFFSET_MIN * 60000);
  shifted.setUTCHours(0, 0, 0, 0);
  return shifted.getTime() - IST_OFFSET_MIN * 60000;
}

const partOf = (hhmm: string): Dose['part'] => {
  const h = Number(hhmm.split(':')[0]);
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'night';
};

/** Pure planning step (tested): which reminders to ring, from the medicine list and today's log. */
export function planReminders(
  medicines: Medicine[],
  taken: { medicineId: string; scheduledFor: string }[],
  name: string,
  t: (k: TKey) => string,
  now = new Date(),
): PlannedReminder[] {
  const takenAt = new Set(taken.map((d) => `${d.medicineId}@${new Date(d.scheduledFor).getTime()}`));
  const day0 = istDayStart(now);
  const out: PlannedReminder[] = [];
  for (let day = 0; day < DAYS_AHEAD; day++) {
    for (const m of medicines) {
      for (const time of m.times) {
        const [h, min] = time.split(':').map(Number);
        const due = day0 + day * 86400000 + (h * 60 + min) * 60000;
        if (takenAt.has(`${m.id}@${due}`)) continue;
        const words = tabletWords(
          { medicineId: m.id, name: m.name, purpose: m.purpose, dose: m.dose, time, clock: '', part: partOf(time), scheduledFor: '', state: 'UPCOMING', takenAt: null },
          t,
        );
        REPEATS_MIN.forEach((after, repeat) => {
          const at = new Date(due + after * 60000);
          if (at.getTime() <= now.getTime()) return;
          out.push({ at, medicineId: m.id, time, repeat, title: t('reminderTitle'), body: fill(t('reminderBody'), { name, tablet: words.tablet }) });
        });
      }
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

let channelReady = false;

/** Loud, high-priority channel shown on the lock screen; then ask for permission (Android 13+ needs the channel first). */
export async function ensureReminderPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  if (Platform.OS === 'android' && !channelReady) {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Medicine reminders',
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 600, 300, 600, 300, 600],
      lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
      sound: 'default',
    });
    channelReady = true;
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.status === 'granted') return true;
  return (await Notifications.requestPermissionsAsync()).status === 'granted';
}

/** Replace every scheduled reminder with the given plan. */
export async function scheduleReminders(plan: PlannedReminder[]): Promise<number> {
  if (!(await ensureReminderPermission())) return 0;
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const r of plan) {
    await Notifications.scheduleNotificationAsync({
      content: { title: r.title, body: r.body, sound: 'default', priority: Notifications.AndroidNotificationPriority.MAX, data: { kind: 'dose', medicineId: r.medicineId, time: r.time, repeat: r.repeat } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: CHANNEL },
    });
  }
  return plan.length;
}

export async function cancelReminders() {
  if (Platform.OS !== 'web') await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
}
