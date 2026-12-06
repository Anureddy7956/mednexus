import { createApp } from './app';
import { env } from './config/env';
import { startWorker } from './jobs/worker';
import { keepAiAwake } from './services/aiClient';

const app = createApp();
app.listen(env.PORT, '0.0.0.0', () => {
  console.log(`MedNexus API on http://0.0.0.0:${env.PORT} (${env.NODE_ENV})`);
  if (env.AUTH_DEV_LOGIN) console.warn('⚠ AUTH_DEV_LOGIN is ON — phone-only sign-in. Development / test-team use only.');
});

// The reminder worker runs inside the API process in development, or when RUN_WORKER=true
// (hosts without background workers). Otherwise run `npm run worker` as its own process.
if (env.NODE_ENV === 'development' || env.RUN_WORKER) startWorker();

if (env.NODE_ENV === 'production') keepAiAwake();
