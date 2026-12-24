function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[n];
}

export type StripMatch =
  | { status: 'match'; medicineId: string }
  | { status: 'other'; readName: string }
  | { status: 'unreadable' };

export function matchStrip(ocr: { text: string; strip_name?: string | null }, meds: { id: string; name: string }[]): StripMatch {
  const hay = normalise(`${ocr.strip_name ?? ''} ${ocr.text}`);
  if (hay) {
    const hayWords = hay.split(' ').filter((w) => w.length >= 6);
    const hits: { id: string; len: number }[] = [];
    for (const m of meds) {
      const key = normalise(m.name)
        .split(' ')
        .find((w) => w.replace(/[^a-z]/g, '').length >= 4);
      if (!key) continue;
      if (hay.includes(key) || hayWords.some((w) => levenshtein(w, key) <= 2)) {
        hits.push({ id: m.id, len: key.length });
      }
    }
    if (hits.length === 1) return { status: 'match', medicineId: hits[0].id };
    if (hits.length > 1) {
      hits.sort((a, b) => b.len - a.len);
      if (hits[0].len > hits[1].len) return { status: 'match', medicineId: hits[0].id };
      return { status: 'unreadable' };
    }
  }
  const rawName = (ocr.strip_name ?? '').trim();
  const letters = rawName.replace(/[^a-zA-Z]/g, '').length;
  if (letters >= 4) return { status: 'other', readName: rawName };
  return { status: 'unreadable' };
}

const BOILERPLATE = /^(tablets?|tabs?|capsules?|caps|i\.?p\.?|b\.?p\.?|u\.?s\.?p\.?|batch|mfg|mfd|exp(iry)?|m\.?r\.?p|each|film|coated|contains|schedule|rx|only|store|keep|dosage|manufactured|marketed|by|ltd|pvt|pharma|limited|india)$/i;

/**
 * Best guess at the medicine name in strip text read on the phone (no AI): the words before
 * the strength ("Dolo 650", "Amlodipine 5 mg"), else the first real word on the strip.
 */
export function guessStripName(text: string): string | null {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const m = line.match(/([A-Za-z][A-Za-z-]{2,}(?:\s+[A-Za-z][A-Za-z-]{2,})?)\s*(\d+(?:\.\d+)?)\s?(mg|mcg|g)?\b/);
    if (m && !BOILERPLATE.test(m[1].split(/\s+/)[0])) return `${m[1]} ${m[2]}${m[3] ? ` ${m[3]}` : ''}`.trim();
  }
  for (const line of lines) {
    const word = line.split(/\s+/).find((w) => /^[A-Za-z-]{4,}$/.test(w) && !BOILERPLATE.test(w));
    if (word) return word;
  }
  return null;
}

