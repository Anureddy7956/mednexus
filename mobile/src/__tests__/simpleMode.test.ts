import { describe, expect, it } from '@jest/globals';
import type { Dose, Medicine } from '@/data/types';
import { dictionaries, fill, type TKey } from '@/i18n';
import { sosMessage, smsLink, whatsappLink } from '@/services/emergency';
import { planReminders } from '@/services/reminders';
import { detectCapture, nextScanStep } from '@/services/capture';
import { nextDose, tabletWords } from '@/services/simpleHome';
import { isStopWord, needsSos } from '@/services/triage';

const t = (k: TKey) => dictionaries.en[k];
const kn = (k: TKey) => dictionaries.kn[k];
const dose = (over: Partial<Dose>): Dose => ({
  medicineId: 'm1', name: 'Amlodipine', purpose: null, dose: '5 mg', time: '09:00', clock: '9:00 AM',
  part: 'morning', scheduledFor: '2026-12-24T03:30:00.000Z', state: 'UPCOMING', takenAt: null, ...over,
});

describe('Simple home', () => {
  it('shows a late tablet before a due one, and nothing once all are taken', () => {
    const list = [dose({ medicineId: 'a', state: 'DUE' }), dose({ medicineId: 'b', state: 'MISSED' }), dose({ medicineId: 'c', state: 'UPCOMING' })];
    expect(nextDose(list)?.medicineId).toBe('b');
    expect(nextDose([dose({ state: 'TAKEN' })])).toBeNull();
  });

  it('names a tablet by purpose or time of day, never by drug name, dose or clock', () => {
    const byPurpose = tabletWords(dose({ purpose: 'BP' }), t);
    expect(byPurpose.tablet).toBe('BP tablet');
    const byPart = tabletWords(dose({ part: 'night', time: '21:00' }), kn);
    expect(byPart.tablet).toBe('ರಾತ್ರಿಯ ಮಾತ್ರೆ');
    expect(byPart.icon).toBe('moon');
    for (const w of [byPurpose, byPart]) expect(`${w.tablet} ${w.part}`).not.toMatch(/Amlodipine|5 mg|\d/);
  });

  it('fills placeholders and leaves unknown ones alone', () => {
    expect(fill('{name}, {tablet} {x}', { name: 'Amma', tablet: 'BP tablet' })).toBe('Amma, BP tablet {x}');
  });
});

describe('reminders', () => {
  const meds: Medicine[] = [{ id: 'm1', name: 'Amlodipine', purpose: 'BP', dose: '5 mg', times: ['09:00', '21:00'] }];
  const now = new Date('2026-12-24T02:30:00.000Z'); // 08:00 IST

  it('rings at the dose time and again at +10 and +20 minutes, for 3 days', () => {
    const plan = planReminders(meds, [], 'Amma', t, now);
    expect(plan).toHaveLength(2 * 3 * 3);
    expect(plan.slice(0, 3).map((r) => r.at.toISOString())).toEqual([
      '2026-12-24T03:30:00.000Z', '2026-12-24T03:40:00.000Z', '2026-12-24T03:50:00.000Z',
    ]);
    expect(plan[0].body).toBe('Amma, it is time for your BP tablet.');
  });

  it('drops a dose already taken and anything in the past', () => {
    const later = new Date('2026-12-24T03:45:00.000Z'); // 09:15 IST: first ring and +10 are past
    const plan = planReminders(meds, [], 'Amma', t, later);
    expect(plan[0].at.toISOString()).toBe('2026-12-24T03:50:00.000Z');
    const taken = planReminders(meds, [{ medicineId: 'm1', scheduledFor: '2026-12-24T03:30:00.000Z' }], 'Amma', t, now);
    expect(taken.some((r) => r.at.toISOString().startsWith('2026-12-24T03'))).toBe(false);
    expect(taken).toHaveLength(2 * 3 * 3 - 3);
  });
});

describe('SOS words', () => {
  it('opens SOS for "help" and danger words in any language, before the AI', () => {
    for (const s of ['help', 'Help me please', 'bachao', 'ಸಹಾಯ ಮಾಡಿ', 'உதவி', 'I have chest pain']) expect(needsSos(s)).toBe(true);
    for (const s of ['which tablet now', 'my knee hurts a little', 'helpful tablet?']) expect(needsSos(s)).toBe(false);
  });

  it('recognises "stop" to cancel the countdown', () => {
    for (const s of ['stop', 'No no', 'ruko', 'ನಿಲ್ಲಿಸಿ', 'ఆపు', 'நிறுத்து']) expect(isStopWord(s)).toBe(true);
    expect(isStopWord('help me')).toBe(false);
  });

  it('builds the family message with location and emergency card', () => {
    const msg = sosMessage({ name: 'Lakshmamma', location: { lat: 12.97, lng: 77.59 }, bloodGroup: 'O+', allergies: ['Penicillin'] });
    expect(msg).toContain('SOS from Lakshmamma');
    expect(msg).toContain('https://maps.google.com/?q=12.97000,77.59000');
    expect(msg).toContain('Allergies: Penicillin');
    // Android separates numbers with ";" and starts the body with "?"; iOS uses "," and "&".
    expect(smsLink(['+919000000011', '+919000000012'], 'hi')).toMatch(/^sms:\+919000000011[;,]\+919000000012[?&]body=hi$/);
    expect(whatsappLink('90000 00011', 'hi')).toBe('whatsapp://send?phone=919000000011&text=hi');
  });
});

describe('Simple-mode camera decisions', () => {
  const zero = { frames: 0, unreadable: 0, nothing: 0, failures: 0 };

  it('finishes on a matched or read strip, never on an unreadable one', () => {
    expect(nextScanStep({ kind: 'STRIP', status: 'match', medicineId: 'm1' }, zero).action).toBe('strip');
    const s = nextScanStep({ kind: 'STRIP', status: 'unreadable' }, zero);
    expect(s.action).toBe('continue');
    let tally = zero;
    let step = s;
    for (let i = 0; i < 5; i++) {
      step = nextScanStep({ kind: 'STRIP', status: 'unreadable' }, tally);
      tally = step.tally;
    }
    expect(step).toMatchObject({ action: 'strip', result: { status: 'unsure' } });
  });

  it('saves reports and X-rays as soon as it sees them', () => {
    expect(nextScanStep({ kind: 'REPORT' }, zero)).toMatchObject({ action: 'save', kind: 'REPORT' });
    expect(nextScanStep({ kind: 'XRAY' }, zero)).toMatchObject({ action: 'save', kind: 'XRAY' });
  });

  it('turns three text-less frames into a symptom photo, but keeps looking for an expected strip', () => {
    let tally = zero;
    let step = nextScanStep({ kind: 'NONE' }, tally);
    for (let i = 0; i < 2; i++) {
      tally = step.tally;
      step = nextScanStep({ kind: 'NONE' }, tally);
    }
    expect(step).toMatchObject({ action: 'save', kind: 'SYMPTOM' });
    expect(nextScanStep({ kind: 'NONE' }, { ...zero, nothing: 5 }, 'STRIP').action).toBe('continue');
  });

  it('speaks a network problem, then gives up on the second one', () => {
    const first = nextScanStep('error', zero);
    expect(first).toMatchObject({ action: 'continue', say: 'networkFail' });
    expect(nextScanStep({ kind: 'NONE', unavailable: true }, first.tally)).toMatchObject({ action: 'giveUp', say: 'networkGaveUp' });
  });
});

describe('detectCapture on the phone', () => {
  it('tells strips, reports and X-rays apart from the text', () => {
    expect(detectCapture({ text: 'AMLODIPINE TABLETS I.P.\nAmlodipine 5 mg\nBatch A123' })).toBe('STRIP');
    expect(detectCapture({ text: 'Test Name Result\nHaemoglobin 11.2 g/dL\nGlucose 132 mg/dL' })).toBe('REPORT');
    expect(detectCapture({ text: 'CHEST PA VIEW\nDigital radiography' })).toBe('XRAY');
    expect(detectCapture({ text: '' })).toBe('NONE');
  });
  it('lets her words win', () => {
    expect(detectCapture({ text: '' }, 'REPORT')).toBe('REPORT');
  });
});

