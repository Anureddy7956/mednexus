import { describe, expect, it } from 'vitest';
import { phoneKey } from '../src/config/env';
import { normalizePhone } from '../src/lib/phone';
import { parseReportText } from '../src/services/reportParser';
import { doseInstant, formatIstTime, istDayStart } from '../src/services/schedule';
import { detectRedFlag } from '../src/services/triage';
import { matchStrip } from '../src/services/stripMatch';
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

describe('matchStrip', () => {
  const meds = [
    { id: 'm1', name: 'Amlodipine 5mg' },
    { id: 'm2', name: 'Metformin 500mg' },
  ];
  it('matches exact medicine name in OCR text', () => {
    expect(matchStrip({ text: 'AMLODIPINE TABLETS IP 5 mg' }, meds)).toEqual({ status: 'match', medicineId: 'm1' });
  });
  it('matches OCR typo within Levenshtein distance 2', () => {
    expect(matchStrip({ text: 'AML0DIPINE 5MG' }, meds)).toEqual({ status: 'match', medicineId: 'm1' });
  });
  it('returns other when strip_name is known but not on patient list', () => {
    expect(matchStrip({ text: 'Dolo 650', strip_name: 'Dolo 650' }, [meds[0]])).toEqual({ status: 'other', readName: 'Dolo 650' });
  });
  it('returns unreadable on empty text or equal tie', () => {
    expect(matchStrip({ text: '' }, meds)).toEqual({ status: 'unreadable' });
    expect(
      matchStrip({ text: 'Amlodipine and Metformin' }, [
        { id: 'a', name: 'Amlodipine' },
        { id: 'b', name: 'Metformin1' },
      ]),
    ).toEqual({ status: 'unreadable' });
  });
});

describe('normalizePhone', () => {
  it('gives every spelling of an Indian number the same +91 form', () => {
    for (const p of ['9000000010', '+919000000010', '919000000010', '09000000010', '+91 90000-00010', ' 90000 00010 ']) {
      expect(normalizePhone(p)).toBe('+919000000010');
    }
  });
  it('keeps other country codes', () => {
    expect(normalizePhone('+14155550123')).toBe('+14155550123');
  });
  it('rejects numbers that are too short or too long', () => {
    for (const p of ['12345', '+91', '123456789012345', 'abc']) expect(normalizePhone(p)).toBeNull();
  });
});

