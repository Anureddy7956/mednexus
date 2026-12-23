import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * How this phone shows MedNexus. Simple = the elder's one screen; Smart = dashboard + tabs.
 * It belongs to the phone (a parent's phone stays Simple even if the son signs in to check it),
 * and only the family can change it, behind the 4-digit PIN.
 */
export type Mode = 'SIMPLE' | 'SMART';
const MODE_KEY = 'mednexus.mode';
const PIN_KEY = 'mednexus.familyPin';

export const isMode = (v: unknown): v is Mode => v === 'SIMPLE' || v === 'SMART';

export async function loadMode(): Promise<Mode | null> {
  const v = await AsyncStorage.getItem(MODE_KEY).catch(() => null);
  return isMode(v) ? v : null;
}

export async function saveMode(mode: Mode) {
  await AsyncStorage.setItem(MODE_KEY, mode).catch(() => {});
}

/** Doctors start in Smart mode; everyone else starts Simple until the family changes it. */
export const defaultMode = (role?: string): Mode => (role === 'DOCTOR' ? 'SMART' : 'SIMPLE');

export const isValidPin = (pin: string) => /^\d{4}$/.test(pin);

async function readPin(): Promise<string | null> {
  if (Platform.OS === 'web') return AsyncStorage.getItem(PIN_KEY);
  return SecureStore.getItemAsync(PIN_KEY);
}

export async function hasPin(): Promise<boolean> {
  return !!(await readPin().catch(() => null));
}

export async function setPin(pin: string) {
  if (!isValidPin(pin)) throw new Error('PIN must be 4 digits');
  if (Platform.OS === 'web') return AsyncStorage.setItem(PIN_KEY, pin);
  return SecureStore.setItemAsync(PIN_KEY, pin, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export async function checkPin(pin: string): Promise<boolean> {
  const saved = await readPin().catch(() => null);
  return !!saved && saved === pin;
}
