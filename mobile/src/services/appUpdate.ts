/**
 * Over-the-air and native update checks (MASTER-BUILD-PLAN §4, P0).
 *
 * - JS changes arrive through EAS Update: checked on start and on every return to the
 *   foreground (at most once per 30 min), downloaded in the background.
 * - Simple Mode never shows anything: a downloaded update is applied when the app comes back
 *   after 10+ min in the background and nothing is busy, or on the next cold start.
 * - Smart Mode gets a small "New version ready" banner.
 * - Native changes need a new APK: `app_config` in Supabase says which build is latest.
 * - Never reloads while a conversation, the camera or SOS is active (setUpdateBusy).
 * Errors are swallowed: an update problem must never reach the user.
 */
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import type { AppStateStatus } from 'react-native';
import type { UiMode } from '@/state/uiMode';

export const CHECK_EVERY_MS = 30 * 60 * 1000;
export const SIMPLE_RELOAD_AFTER_BG_MS = 10 * 60 * 1000;

export interface UpdateState {
  /** A new JS bundle is downloaded and waits for a reload. */
  otaReady: boolean;
  /** A newer APK exists. */
  nativeAvailable: boolean;
  apkUrl: string | null;
}

type Listener = (s: UpdateState) => void;

/** Overridable in tests. */
export const env = {
  enabled: (): boolean => !__DEV__ && Updates.isEnabled,
  supabaseUrl: (): string => (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim(),
  supabaseAnonKey: (): string => (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim(),
  nativeBuild: (): string | null => Application.nativeBuildVersion,
};

let state: UpdateState = { otaReady: false, nativeAvailable: false, apkUrl: null };
const listeners = new Set<Listener>();
const busy = new Set<string>();
let lastCheck = 0;
let backgroundedAt: number | null = null;
let checking = false;

function setState(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
}

export function getUpdateState(): UpdateState {
  return state;
}

export function subscribeUpdates(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Mark something the user is in the middle of; no reload happens while any reason is busy. */
export function setUpdateBusy(reason: string, isBusy: boolean): void {
  if (isBusy) busy.add(reason);
  else busy.delete(reason);
}

export function isUpdateBusy(): boolean {
  return busy.size > 0;
}

export function shouldCheck(now: number, last: number): boolean {
  return last === 0 || now - last >= CHECK_EVERY_MS;
}

/** True when the installed APK's build number is below the latest released one. */
export function isNativeOutdated(current: string | null, latest: number): boolean {
  const cur = Number.parseInt(current ?? '', 10);
  if (!Number.isFinite(cur) || !Number.isFinite(latest) || latest <= 0) return false;
  return cur < latest;
}

async function checkOta(): Promise<void> {
  const res = await Updates.checkForUpdateAsync();
  if (!res.isAvailable) return;
  const fetched = await Updates.fetchUpdateAsync();
  if (fetched.isNew) setState({ otaReady: true });
}

async function checkNative(): Promise<void> {
  const url = env.supabaseUrl();
  const key = env.supabaseAnonKey();
  if (!url || !key) return; // Supabase not configured yet: skip silently
  const r = await fetch(`${url}/rest/v1/app_config?id=eq.1&select=latest_version_code,latest_apk_url`, {
    // apikey header only: works with both the new sb_publishable_ keys (not JWTs) and legacy anon JWTs.
    headers: { apikey: key },
  });
  if (!r.ok) return;
  const rows = (await r.json()) as { latest_version_code: number; latest_apk_url: string | null }[];
  const row = rows[0];
  if (!row) return;
  const outdated = isNativeOutdated(env.nativeBuild(), row.latest_version_code);
  setState({ nativeAvailable: outdated && !!row.latest_apk_url, apkUrl: outdated ? row.latest_apk_url : null });
}

/** Runs both checks, throttled to once per 30 min. Never throws. */
export async function checkForUpdates(now = Date.now()): Promise<void> {
  if (!env.enabled() || checking || !shouldCheck(now, lastCheck)) return;
  checking = true;
  lastCheck = now;
  try {
    await Promise.allSettled([checkOta(), checkNative()]);
  } finally {
    checking = false;
  }
}

/** Reloads into the downloaded bundle unless something is busy. Returns true if it reloaded. */
export async function applyUpdateNow(): Promise<boolean> {
  if (!state.otaReady || isUpdateBusy()) return false;
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    return false;
  }
}

/** Call from an AppState listener. */
export async function handleAppState(next: AppStateStatus, mode: UiMode, now = Date.now()): Promise<void> {
  if (next === 'background' || next === 'inactive') {
    if (backgroundedAt === null) backgroundedAt = now;
    return;
  }
  if (next !== 'active') return;
  const awayMs = backgroundedAt === null ? 0 : now - backgroundedAt;
  backgroundedAt = null;
  if (mode === 'SIMPLE' && state.otaReady && awayMs >= SIMPLE_RELOAD_AFTER_BG_MS) {
    if (await applyUpdateNow()) return;
  }
  await checkForUpdates(now);
}

export function __resetUpdatesForTests(): void {
  state = { otaReady: false, nativeAvailable: false, apkUrl: null };
  listeners.clear();
  busy.clear();
  lastCheck = 0;
  backgroundedAt = null;
  checking = false;
}
