import { describe, expect, it } from 'vitest';
import { phoneKey } from '../src/config/env';
import { parseReportText } from '../src/services/reportParser';
import { doseInstant, formatIstTime, istDayStart } from '../src/services/schedule';
import { detectRedFlag } from '../src/services/triage';
import { say } from '../src/services/voiceText';

describe('reportParser', () => {
  it('extracts values and flags out-of-range ones', () => {
    const v = parseReportText('Total Cholesterol : 214 mg/dL\nLDL Cholesterol: 162\nHDL 46\nHbA1c 6.4 %');
    expect(v.map((x) => [x.name, x.value, x.abnormal])).toEqual([
      ['Total cholesterol', 214, true],
      ['LDL cholesterol', 162, true],
      ['HDL cholesterol', 46, false],
      ['HbA1c', 6.4, true],
    ]);
  });
  it('ignores lines it does not know', () => {
    expect(parseReportText('Patient ID 12345\nRandom 999')).toEqual([]);
  });
});

describe('schedule (IST)', () => {
  it('computes the IST day start in UTC', () => {
    // 2026-11-30 02:00 UTC = 07:30 IST → IST day started 2026-11-29 18:30 UTC
    expect(istDayStart(new Date('2026-11-30T02:00:00Z')).toISOString()).toBe('2026-11-29T18:30:00.000Z');
  });
  it('maps 09:00 IST to 03:30 UTC', () => {
    const day = istDayStart(new Date('2026-11-30T02:00:00Z'));
    const at = doseInstant(day, '09:00');
    expect(at.toISOString()).toBe('2026-11-30T03:30:00.000Z');
    expect(formatIstTime(at)).toBe('9:00 AM');
  });
});

describe('triage', () => {
  it('flags emergencies in several languages', () => {
    expect(detectRedFlag('sudden chest pain')).toBe('chest pain');
    expect(detectRedFlag('ಎದೆ ನೋವು')).toBe('chest pain');
    expect(detectRedFlag('mild cough')).toBeNull();
  });
});

describe('phoneKey (test-team allow-list)', () => {
  it('matches the same Indian number written different ways', () => {
    expect(phoneKey('+91 97400 66913')).toBe('9740066913');
    expect(phoneKey('9740066913')).toBe('9740066913');
    expect(phoneKey('+91-9740066913')).toBe(phoneKey('919740066913'));
  });
});

describe('voiceText', () => {
  it('substitutes variables in Kannada and falls back to English for unknown lang', () => {
    const kn = say('booked', 'kn', { doctor: 'Dr. Rao', day: 'ನಾಳೆ' });
    expect(kn).toContain('Dr. Rao');
    expect(kn).toContain('ನಾಳೆ');
    expect(say('notBooked', 'fr')).toBe("Okay, I won't book it.");
  });
});
