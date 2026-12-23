import { z } from 'zod';

/**
 * One spelling per phone number, so "98765 43210", "09876543210", "919876543210" and
 * "+91 98765-43210" are the same account. Numbers without a country code are Indian (+91).
 */
export function normalizePhone(input: string): string | null {
  const s = input.trim();
  const digits = s.replace(/\D/g, '');
  let e164: string;
  if (s.startsWith('+')) e164 = `+${digits}`;
  else if (digits.length === 10) e164 = `+91${digits}`;
  else if (digits.length === 11 && digits.startsWith('0')) e164 = `+91${digits.slice(1)}`;
  else if (digits.length === 12 && digits.startsWith('91')) e164 = `+${digits}`;
  else return null;
  return /^\+\d{10,14}$/.test(e164) ? e164 : null;
}

/** Zod field for a phone number from a form: validated and normalized to +<country><number>. */
export const phoneField = z.string().transform((s, ctx) => {
  const p = normalizePhone(s);
  if (!p) {
    ctx.addIssue({ code: 'custom', message: 'Enter a valid phone number' });
    return z.NEVER;
  }
  return p;
});
