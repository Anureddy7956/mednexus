import * as Linking from 'expo-linking';
import * as Location from 'expo-location';
import { Alert, Platform } from 'react-native';

export const NATIONAL_AMBULANCE = '108';
export const NATIONAL_EMERGENCY = '112';

export async function callNumber(phone: string): Promise<boolean> {
  const url = `tel:${phone}`;
  try {
    if (Platform.OS !== 'web' && !(await Linking.canOpenURL(url))) throw new Error('no dialer');
    await Linking.openURL(url);
    return true;
  } catch {
    Alert.alert('Cannot place call', `Please dial ${phone} manually.`);
    return false;
  }
}

/** Asks for location only when the user consents during an emergency. */
export async function getEmergencyLocation(): Promise<{ lat: number; lng: number } | null> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}

export const mapsLink = (lat: number, lng: number) => `https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}`;
