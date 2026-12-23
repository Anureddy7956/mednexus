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

/** The SOS text for family: who, where, and the emergency card. Sent from the phone's own SMS/WhatsApp. */
export function sosMessage(p: {
  name: string;
  location?: { lat: number; lng: number } | null;
  bloodGroup?: string | null;
  allergies?: string[];
  conditions?: string[];
  doctor?: string | null;
}): string {
  const lines = [`SOS from ${p.name} (MedNexus). Please call or come now.`];
  if (p.location) lines.push(`Location: ${mapsLink(p.location.lat, p.location.lng)}`);
  if (p.bloodGroup) lines.push(`Blood group: ${p.bloodGroup}`);
  if (p.allergies?.length) lines.push(`Allergies: ${p.allergies.join(', ')}`);
  if (p.conditions?.length) lines.push(`Conditions: ${p.conditions.join(', ')}`);
  if (p.doctor) lines.push(`Family doctor: ${p.doctor}`);
  return lines.join('\n');
}

/** Android/iOS SMS link with several recipients and the message filled in. */
export const smsLink = (phones: string[], body: string) =>
  `sms:${phones.join(Platform.OS === 'ios' ? ',' : ';')}${Platform.OS === 'ios' ? '&' : '?'}body=${encodeURIComponent(body)}`;

/** WhatsApp chat with one person, message filled in (numbers without +, with country code). */
export const whatsappLink = (phone: string, body: string) => {
  const digits = phone.replace(/\D/g, '');
  const intl = digits.length === 10 ? `91${digits}` : digits;
  return `whatsapp://send?phone=${intl}&text=${encodeURIComponent(body)}`;
};

