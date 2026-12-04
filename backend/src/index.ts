import { createApp } from './app';
import { env } from './config/env';
import { startWorker } from './jobs/worker';

const app = createApp();
app.listen(env.PORT, '0.0.0.0', () => {
  console.log(`MedNexus API on http://0.0.0.0:${env.PORT} (${env.NODE_ENV})`);
  if (env.AUTH_DEV_LOGIN) console.warn('⚠ AUTH_DEV_LOGIN is ON — phone-only sign-in. Development use only.');
});

// In development the job worker runs inside the API process; in production run `npm run worker` separately.
if (env.NODE_ENV === 'development') startWorker();
