import type { TKey } from '@/i18n';
import type { CameraKind, CameraResult } from './useConversation';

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
