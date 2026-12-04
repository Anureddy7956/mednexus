import { Worker } from 'bullmq';
import { notify } from '../services/notify';
import { scanDoses } from './doses';
import { connection, ensureSchedulers, QUEUE } from './queue';

/** Processes background jobs. Run with `npm run worker`, or in-process in development. */
export async function startWorker() {
  if (!connection) {
    console.warn('[worker] REDIS_URL not set — background jobs disabled');
    return null;
  }
  await ensureSchedulers();
  const worker = new Worker(
    QUEUE,
    async (job) => {
      if (job.name === 'scan-doses') return scanDoses();
      if (job.name === 'follow-up') {
        const { userId, text } = job.data as { userId: string; text: string };
        await notify([userId], 'follow_up', 'Follow-up reminder', text);
      }
    },
    { connection },
  );
  worker.on('failed', (job, err) => console.error(`[worker] ${job?.name} failed:`, err.message));
  console.log('[worker] started');
  return worker;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startWorker();
}
