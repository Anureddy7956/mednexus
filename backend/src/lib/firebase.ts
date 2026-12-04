import { readFileSync } from 'node:fs';
import { cert, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { env } from '../config/env';

let app: App | null = null;

/** Firebase is optional in development; every caller must handle `null`. */
export function firebase(): App | null {
  if (app) return app;
  if (!env.FIREBASE_SERVICE_ACCOUNT_PATH) return null;
  const serviceAccount = JSON.parse(readFileSync(env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8'));
  app = initializeApp({ credential: cert(serviceAccount) });
  return app;
}

export async function verifyFirebaseToken(idToken: string) {
  const a = firebase();
  if (!a) return null;
  return getAuth(a).verifyIdToken(idToken, true);
}

export async function sendPush(tokens: string[], title: string, body: string, data: Record<string, string> = {}) {
  const a = firebase();
  if (!a || tokens.length === 0) return;
  await getMessaging(a).sendEachForMulticast({ tokens, notification: { title, body }, data });
}
