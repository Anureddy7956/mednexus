import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import type { Dose, Medicine } from '@/data/types';
import { api } from '@/services/api';
import { planReminders, scheduleReminders } from '@/services/reminders';
import { speak } from '@/services/speech';
import { useApp } from '@/state/AppContext';

// While the app is open a reminder still shows and rings; it is also spoken (below).
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

const listeners = new Set<() => void>();
/** Ask for the reminders to be planned again (after a dose is marked or medicines change). */
export const requestReminderSync = () => listeners.forEach((fn) => fn());

/** Keeps the phone's medicine reminders in step with the server and speaks them aloud. */
export function useReminders() {
  const { profile, lang, t } = useApp();
  const userId = profile?.id;
  const firstName = profile?.name.split(' ')[0] ?? '';

  useEffect(() => {
    if (!userId || Platform.OS === 'web') return;
    let running = false;
    const sync = async () => {
      if (running) return;
      running = true;
      try {
        const [meds, today] = await Promise.all([api.get<Medicine[]>('/v1/medicines'), api.get<Dose[]>('/v1/medicines/today')]);
        await scheduleReminders(planReminders(meds, today.filter((d) => d.state === 'TAKEN'), firstName, t));
      } catch {
        // Offline: the reminders already scheduled keep ringing; we re-plan next time.
      } finally {
        running = false;
      }
    };
    void sync();
    listeners.add(sync);
    const appState = AppState.addEventListener('change', (s) => s === 'active' && void sync());
    return () => {
      listeners.delete(sync);
      appState.remove();
    };
  }, [userId, firstName, t]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const say = (n: Notifications.Notification) => {
      if (n.request.content.data?.kind === 'dose' && n.request.content.body) speak(n.request.content.body, lang);
    };
    const received = Notifications.addNotificationReceivedListener(say);
    const opened = Notifications.addNotificationResponseReceivedListener((r) => say(r.notification));
    return () => {
      received.remove();
      opened.remove();
    };
  }, [lang]);
}
