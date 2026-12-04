/**
 * Turns OCR text into numbers and flags out-of-range values.
 * This is deliberately deterministic code, not AI: a value is "high" because it is
 * above a published reference range, never because a model guessed.
 */
export interface ParsedValue {
  name: string;
  value: number;
  unit: string;
  refLow: number;
  refHigh: number;
  abnormal: boolean;
}

const REFERENCE: Record<string, { unit: string; low: number; high: number; aliases: RegExp }> = {
  'Total cholesterol': { unit: 'mg/dL', low: 0, high: 200, aliases: /total\s*cholesterol/i },
  'LDL cholesterol': { unit: 'mg/dL', low: 0, high: 100, aliases: /\bldl\b/i },
  'HDL cholesterol': { unit: 'mg/dL', low: 40, high: 999, aliases: /\bhdl\b/i },
  Triglycerides: { unit: 'mg/dL', low: 0, high: 150, aliases: /triglyceride/i },
  'Fasting glucose': { unit: 'mg/dL', low: 70, high: 100, aliases: /fasting\s*(blood\s*)?(glucose|sugar)|\bfbs\b/i },
  'Post-meal glucose': { unit: 'mg/dL', low: 70, high: 140, aliases: /(pp|post\s*prandial|post[-\s]*meal)\s*(blood\s*)?(glucose|sugar)|\bppbs\b/i },
  HbA1c: { unit: '%', low: 4, high: 5.7, aliases: /hba1c|glycated/i },
  Hemoglobin: { unit: 'g/dL', low: 12, high: 17, aliases: /ha?emoglobin\b|\bhb\b/i },
  Creatinine: { unit: 'mg/dL', low: 0.6, high: 1.3, aliases: /creatinine/i },
  TSH: { unit: 'µIU/mL', low: 0.4, high: 4.0, aliases: /\btsh\b/i },
};

/** Maps parsed names to HealthMetric types so trends build up automatically. */
export const METRIC_FOR: Record<string, string> = {
  'Fasting glucose': 'FASTING_SUGAR',
  HbA1c: 'HBA1C',
  'LDL cholesterol': 'LDL',
};

export function parseReportText(text: string): ParsedValue[] {
  const out: ParsedValue[] = [];
  for (const line of text.split(/\r?\n/)) {
    for (const [name, ref] of Object.entries(REFERENCE)) {
      if (!ref.aliases.test(line) || out.some((v) => v.name === name)) continue;
      const m = line.replace(ref.aliases, ' ').match(/(\d+(?:\.\d+)?)/);
      if (m) {
        const value = parseFloat(m[1]);
        out.push({ name, value, unit: ref.unit, refLow: ref.low, refHigh: ref.high, abnormal: value < ref.low || value > ref.high });
      }
      break;
    }
  }
  return out;
}
