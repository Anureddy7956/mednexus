import type { TKey } from '@/i18n';
import type { CameraKind, CameraResult } from './useConversation';

/**
 * What did the camera see? Same rules as the server (backend/src/services/captureKind.ts),
 * run on the phone on text read by ML Kit, so it works fast and offline.
 */
export type Detected = 'STRIP' | 'REPORT' | 'XRAY' | 'SYMPTOM' | 'NONE';


/** What POST /v1/scan/auto says about one frame. */
export type AutoScanRes =
  | { kind: 'STRIP'; status: 'match'; medicineId: string }
  | { kind: 'STRIP'; status: 'other'; readName: string }
  | { kind: 'STRIP'; status: 'unreadable' }
  | { kind: 'REPORT' | 'XRAY' | 'SYMPTOM' }
  | { kind: 'NONE'; unavailable?: boolean };

export interface ScanTally {
  frames: number;
  unreadable: number; // strip-looking frames we could not read
  nothing: number; // frames with no readable text at all
  failures: number; // network or AI service errors
}

export type ScanStep =
  | { action: 'strip'; result: CameraResult; tally: ScanTally; say?: TKey }
  | { action: 'save'; kind: 'REPORT' | 'XRAY' | 'SYMPTOM'; tally: ScanTally; say?: TKey }
  | { action: 'giveUp'; result: CameraResult | null; tally: ScanTally; say?: TKey }
  | { action: 'continue'; tally: ScanTally; say?: TKey };

/**
 * Pure decision for one camera frame (tested). Never claims a strip it could not read;
 * three text-less frames with no hint become a photo of where it hurts.
 */
export function nextScanStep(res: AutoScanRes | 'error', prev: ScanTally, hint?: CameraKind): ScanStep {
  const tally = { ...prev, frames: prev.frames + 1 };
  if (res === 'error' || (res.kind === 'NONE' && res.unavailable)) {
    tally.failures += 1;
    if (tally.failures >= 2) return { action: 'giveUp', result: hint === 'STRIP' ? { kind: 'STRIP', status: 'unsure' } : null, tally, say: 'networkGaveUp' };
    return { action: 'continue', tally, say: 'networkFail' };
  }
  if (res.kind === 'STRIP') {
    if (res.status === 'match') return { action: 'strip', result: { kind: 'STRIP', status: 'match', medicineId: res.medicineId }, tally };
    if (res.status === 'other') return { action: 'strip', result: { kind: 'STRIP', status: 'other', readName: res.readName }, tally };
    tally.unreadable += 1;
    if (tally.unreadable >= 5) return { action: 'strip', result: { kind: 'STRIP', status: 'unsure' }, tally };
    return { action: 'continue', tally, say: tally.unreadable === 2 ? 'holdCloser' : tally.unreadable === 4 ? 'turnSlowly' : undefined };
  }
  if (res.kind === 'REPORT' || res.kind === 'XRAY' || res.kind === 'SYMPTOM') return { action: 'save', kind: res.kind, tally };
  // No readable text.
  tally.nothing += 1;
  if (!hint && tally.nothing >= 3) return { action: 'save', kind: 'SYMPTOM', tally };
  if (hint === 'SYMPTOM') return { action: 'save', kind: 'SYMPTOM', tally };
  return { action: 'continue', tally, say: tally.nothing === 2 ? (hint === 'REPORT' ? 'holdFlat' : 'holdCloser') : undefined };
}

const LAB = /\b(ha?emoglobin|hba1c|glucose|sugar\s*\(|cholesterol|triglyceride|creatinine|urea|platelet|wbc|rbc|esr|bilirubin|tsh|thyroid|reference\s*(range|interval)|normal\s*range|biological\s*ref|test\s*name|investigation|pathology|laboratory|specimen|sample\s*type|mg\/dl|g\/dl|mmol\/l|iu\/l|cells\/cumm)\b/gi;
const XRAY = /\b(x[-\s]?ray|radiograph|radiology|(pa|ap)\s*view|chest\s*(pa|ap)|lateral\s*view|digital\s*radiography)\b/i;
const STRIP = /\b(\d+(\.\d+)?\s?mg|tablets?|tabs?|capsules?|caps|i\.?p\.?|b\.?p\.?|u\.?s\.?p\.?|batch|b\.?\s?no|mfg|mfd|exp(iry)?|m\.?r\.?p|each\s+(film[-\s]coated\s+)?tablet\s+contains|schedule\s+h|rx\s+only)\b/gi;

export function detectCapture(ocr: { text: string; strip_name?: string | null }, hint?: CameraKind | 'XRAY' | null): Detected {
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
