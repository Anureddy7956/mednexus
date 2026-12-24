/**
 * What did the camera see? Decided from the text read off the photo (Groq has no free image
 * model), as PRODUCT-DESIGN §2 says: medicine words or "mg" → strip; lab words → report;
 * X-ray markers → X-ray; no readable text → nothing yet (keep looking, then a symptom photo).
 * Whatever the person said ("read this report") wins.
 */
export type CaptureKind = 'STRIP' | 'REPORT' | 'XRAY' | 'SYMPTOM';
export type Detected = CaptureKind | 'NONE';

const LAB = /\b(ha?emoglobin|hba1c|glucose|sugar\s*\(|cholesterol|triglyceride|creatinine|urea|platelet|wbc|rbc|esr|bilirubin|tsh|thyroid|reference\s*(range|interval)|normal\s*range|biological\s*ref|test\s*name|investigation|pathology|laboratory|specimen|sample\s*type|mg\/dl|g\/dl|mmol\/l|iu\/l|cells\/cumm)\b/gi;
const XRAY = /\b(x[-\s]?ray|radiograph|radiology|(pa|ap)\s*view|chest\s*(pa|ap)|lateral\s*view|digital\s*radiography)\b/i;
const STRIP = /\b(\d+(\.\d+)?\s?mg|tablets?|tabs?|capsules?|caps|i\.?p\.?|b\.?p\.?|u\.?s\.?p\.?|batch|b\.?\s?no|mfg|mfd|exp(iry)?|m\.?r\.?p|each\s+(film[-\s]coated\s+)?tablet\s+contains|schedule\s+h|rx\s+only)\b/gi;

export function detectCapture(ocr: { text: string; strip_name?: string | null }, hint?: CaptureKind | null): Detected {
  if (hint) return hint;
  const text = ocr.text ?? '';
  const letters = text.replace(/[^\p{L}\p{N}]/gu, '');
  const lab = text.match(LAB)?.length ?? 0;
  const strip = text.match(STRIP)?.length ?? 0;
  if (XRAY.test(text)) return 'XRAY';
  if (lab >= 2 || (lab >= 1 && strip === 0 && letters.length > 60)) return 'REPORT';
  if (ocr.strip_name || strip >= 1) return 'STRIP';
  if (letters.length < 8) return 'NONE';
  // Plenty of text but no strip or lab words: a printed paper; treat it as a report.
  return letters.length >= 80 ? 'REPORT' : 'NONE';
}
