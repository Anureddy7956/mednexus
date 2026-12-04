import { describe, expect, it } from '@jest/globals';
import { qs } from '@/services/api';
import { detectRedFlag } from '@/services/triage';

describe('triage red flags', () => {
  it.each([
    ['I have chest pain since morning', 'chest pain'],
    ['Amma fainted in the kitchen', 'unconsciousness'],
    ['shortness of breath when walking', 'breathing difficulty'],
    ['ಎದೆ ನೋವು ಇದೆ', 'chest pain'],
    ['सीने में दर्द हो रहा है', 'chest pain'],
  ])('flags "%s"', (text, reason) => {
    expect(detectRedFlag(text)).toBe(reason);
  });

  it('does not flag routine symptoms', () => {
    expect(detectRedFlag('mild itchy rash on my arm')).toBeNull();
  });
});

describe('qs', () => {
  it('builds a query string and skips empty values', () => {
    expect(qs({ patientId: 'a b', type: undefined })).toBe('?patientId=a%20b');
    expect(qs({})).toBe('');
  });
});
