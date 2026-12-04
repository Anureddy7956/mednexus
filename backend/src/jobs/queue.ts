import { Queue } from 'bullmq';
import { env } from '../config/env';
import { notify } from '../services/notify';

/**
 * Background jobs live in Redis (BullMQ) so they survive restarts and run exactly
 * once even with several API servers. Without Redis (tests) we degrade gracefully.
 */
export const QUEUE = 'mednexus';

export const connection = env.REDIS_URL ? { url: env.REDIS_URL, maxRetriesPerRequest: null } : null;
export const queue = connection ? new Queue(QUEUE, { connection }) : null;

export async function scheduleFollowUp(userId: string, text: string, delayMs: number) {
  if (!queue) {
    // No Redis: record it immediately so nothing is silently lost.
    await notify([userId], 'follow_up', 'Reminder saved', text);
    return;
  }
  await queue.add('follow-up', { userId, text }, { delay: delayMs, removeOnComplete: true, attempts: 3 });
}

/** Repeating every 5 minutes: medicine-due reminders and missed-dose alerts. */
export async function ensureSchedulers() {
  if (!queue) return;
  await queue.upsertJobScheduler('scan-doses', { every: 5 * 60 * 1000 }, { name: 'scan-doses' });
}
