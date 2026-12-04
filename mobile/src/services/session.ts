import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * The sign-in token lives in the OS keychain / keystore (SecureStore), not in plain storage,
 * so other apps and backups cannot read it. Web has no keychain, so it falls back to AsyncStorage.
 */
const KEY = 'mednexus.token';

export async function loadToken(): Promise<string | null> {
  if (Platform.OS === 'web') return AsyncStorage.getItem(KEY);
  return SecureStore.getItemAsync(KEY);
}

export async function saveToken(token: string) {
  if (Platform.OS === 'web') return AsyncStorage.setItem(KEY, token);
  return SecureStore.setItemAsync(KEY, token, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export async function clearToken() {
  if (Platform.OS === 'web') return AsyncStorage.removeItem(KEY);
  return SecureStore.deleteItemAsync(KEY);
}
