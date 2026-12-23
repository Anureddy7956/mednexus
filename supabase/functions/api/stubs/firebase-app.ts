// Firebase is optional: backend/src/lib/firebase.ts returns null unless FIREBASE_SERVICE_ACCOUNT_PATH is set.
export type App = Record<string, never>;
const unavailable = (): never => {
  throw new Error("Firebase is not available in the Supabase api function");
};
export const cert = unavailable;
export const initializeApp = unavailable;
