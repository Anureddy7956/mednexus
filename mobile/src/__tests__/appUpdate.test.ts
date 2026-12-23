import { beforeEach, expect, jest, test } from '@jest/globals';

import * as Updates from 'expo-updates';
import {
  __resetUpdatesForTests,
  applyUpdateNow,
  CHECK_EVERY_MS,
  checkForUpdates,
  env,
  getUpdateState,
  handleAppState,
  isNativeOutdated,
  setUpdateBusy,
  shouldCheck,
  SIMPLE_RELOAD_AFTER_BG_MS,
} from '@/services/appUpdate';

// babel-jest hoists these above the imports.
jest.mock('expo-updates', () => ({
  isEnabled: true,
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(),
  reloadAsync: jest.fn(),
}));
jest.mock('expo-application', () => ({ nativeBuildVersion: '3' }));

const mocked = jest.mocked(Updates);
const fetchMock = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const realEnv = { ...env };

beforeEach(() => {
  __resetUpdatesForTests();
  jest.clearAllMocks();
  Object.assign(env, realEnv);
  env.enabled = () => true;
  env.supabaseUrl = () => '';
  env.supabaseAnonKey = () => '';
  env.nativeBuild = () => '3';
  (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
  mocked.checkForUpdateAsync.mockResolvedValue({ isAvailable: true } as never);
  mocked.fetchUpdateAsync.mockResolvedValue({ isNew: true } as never);
  mocked.reloadAsync.mockResolvedValue(undefined as never);
});

test('downloads an available update and marks it ready', async () => {
  await checkForUpdates(1_000);
  expect(mocked.fetchUpdateAsync).toHaveBeenCalled();
  expect(getUpdateState().otaReady).toBe(true);
});

test('does nothing when updates are disabled (dev / Expo Go)', async () => {
  env.enabled = () => false;
  await checkForUpdates(1_000);
  expect(mocked.checkForUpdateAsync).not.toHaveBeenCalled();
});

test('checks at most once per 30 minutes', async () => {
  await checkForUpdates(1_000);
  await checkForUpdates(1_000 + CHECK_EVERY_MS - 1);
  expect(mocked.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  await checkForUpdates(1_000 + CHECK_EVERY_MS);
  expect(mocked.checkForUpdateAsync).toHaveBeenCalledTimes(2);
  expect(shouldCheck(0, 0)).toBe(true);
});

test('never reloads while busy', async () => {
  await checkForUpdates(1_000);
  setUpdateBusy('sos', true);
  expect(await applyUpdateNow()).toBe(false);
  expect(mocked.reloadAsync).not.toHaveBeenCalled();
  setUpdateBusy('sos', false);
  expect(await applyUpdateNow()).toBe(true);
});

test('Simple Mode reloads silently only after 10+ min away and when idle', async () => {
  await checkForUpdates(1_000);
  await handleAppState('background', 'SIMPLE', 2_000);
  await handleAppState('active', 'SIMPLE', 2_000 + SIMPLE_RELOAD_AFTER_BG_MS - 1);
  expect(mocked.reloadAsync).not.toHaveBeenCalled();

  await handleAppState('background', 'SIMPLE', 10_000);
  setUpdateBusy('conversation', true);
  await handleAppState('active', 'SIMPLE', 10_000 + SIMPLE_RELOAD_AFTER_BG_MS);
  expect(mocked.reloadAsync).not.toHaveBeenCalled();

  setUpdateBusy('conversation', false);
  await handleAppState('background', 'SIMPLE', 20_000);
  await handleAppState('active', 'SIMPLE', 20_000 + SIMPLE_RELOAD_AFTER_BG_MS);
  expect(mocked.reloadAsync).toHaveBeenCalledTimes(1);
});

test('Smart Mode never reloads by itself (it shows the banner instead)', async () => {
  await checkForUpdates(1_000);
  await handleAppState('background', 'SMART', 2_000);
  await handleAppState('active', 'SMART', 2_000 + SIMPLE_RELOAD_AFTER_BG_MS * 3);
  expect(mocked.reloadAsync).not.toHaveBeenCalled();
  expect(getUpdateState().otaReady).toBe(true);
});

test('native version compare', () => {
  expect(isNativeOutdated('3', 4)).toBe(true);
  expect(isNativeOutdated('4', 4)).toBe(false);
  expect(isNativeOutdated('5', 4)).toBe(false);
  expect(isNativeOutdated(null, 4)).toBe(false);
  expect(isNativeOutdated('3', 0)).toBe(false);
});

test('skips the native check when Supabase is not configured', async () => {
  await checkForUpdates(1_000);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(getUpdateState().nativeAvailable).toBe(false);
});

test('flags a newer APK from app_config', async () => {
  env.supabaseUrl = () => 'https://example.supabase.co';
  env.supabaseAnonKey = () => 'anon';
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => [{ latest_version_code: 4, latest_apk_url: 'https://example.com/a.apk' }],
  });
  await checkForUpdates(1_000);
  expect(String(fetchMock.mock.calls[0][0])).toContain('/rest/v1/app_config');
  expect(getUpdateState()).toMatchObject({ nativeAvailable: true, apkUrl: 'https://example.com/a.apk' });
});

test('update errors never throw', async () => {
  mocked.checkForUpdateAsync.mockRejectedValue(new Error('offline'));
  await expect(checkForUpdates(1_000)).resolves.toBeUndefined();
});
