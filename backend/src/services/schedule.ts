/**
 * Medicine times are stored as local "HH:mm" (what a family types in).
 * MedNexus currently serves India, so local time is IST (UTC+05:30, no DST).
 * Converting in one place keeps the reminder job and the API consistent.
 */
export const IST_OFFSET_MIN = 330;

/** Start of "today" in IST, returned as a UTC Date. */
export function istDayStart(now = new Date()): Date {
  const shifted = new Date(now.getTime() + IST_OFFSET_MIN * 60000);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - IST_OFFSET_MIN * 60000);
}

/** UTC instant for an IST "HH:mm" on the IST day starting at `dayStart`. */
export function doseInstant(dayStart: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(dayStart.getTime() + (h * 60 + m) * 60000);
}

export function formatIstTime(d: Date): string {
  const shifted = new Date(d.getTime() + IST_OFFSET_MIN * 60000);
  let h = shifted.getUTCHours();
  const m = shifted.getUTCMinutes();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}

export const partOfDay = (hhmm: string) => {
  const h = Number(hhmm.split(':')[0]);
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'night';
};
