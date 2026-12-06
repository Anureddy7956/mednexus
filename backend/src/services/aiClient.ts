import { env } from '../config/env';

/**
 * Client for the Python AI service (Gemini, OCR, Whisper).
 * The Gemini key lives ONLY in the AI service; this backend authenticates to it
 * with a shared secret, and the mobile app never talks to it directly.
 */
export class AiUnavailable extends Error {}

// Tolerate a trailing slash in the configured URL ("https://x.onrender.com/").
const AI_BASE = env.AI_SERVICE_URL.trim().replace(/\/+$/, '');

async function call<T>(path: string, init: RequestInit, timeoutMs = 30000): Promise<T> {
  if (!AI_BASE) throw new AiUnavailable('AI service not configured');
  const res = await fetch(`${AI_BASE}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), 'X-Internal-Secret': env.AI_SERVICE_SECRET },
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((e) => {
    throw new AiUnavailable(`AI service unreachable: ${(e as Error).message}`);
  });
  if (res.status === 503) throw new AiUnavailable('AI model not configured');
  if (res.status === 401) throw new AiUnavailable('AI service rejected the shared secret (check AI_SERVICE_SECRET / INTERNAL_SECRET)');
  if (res.status === 404) throw new AiUnavailable(`AI service has no ${path} (check AI_SERVICE_URL)`);
  if (!res.ok) throw new AiUnavailable(`AI service error ${res.status}`);
  return (await res.json()) as T;
}

export interface ChatAiResult {
  reply: string;
  severity: 'NOT_SERIOUS' | 'SEE_DOCTOR' | 'EMERGENCY' | null;
  actions: { label: string; action: 'book' | 'remind' | 'sos' }[];
  doctor_summary: string[];
  suggestion: string | null;
  risk: 'CRITICAL' | 'MODERATE' | 'LOW' | null;
}

// 50 s: under the phone's 60 s limit, so the user always gets a reply (or the honest fallback).
export const aiChat = (body: {
  lang: string;
  messages: { role: 'user' | 'assistant'; text: string }[];
  input: string;
  patient_context: string;
}) =>
  call<ChatAiResult>('/v1/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 50000);

function form(file: Buffer, mime: string, name: string, extra: Record<string, string> = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([new Uint8Array(file)], { type: mime }), name);
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return fd;
}

export const aiOcr = (file: Buffer, mime: string, kind: string) =>
  call<{ text: string; title: string; strip_name?: string | null; engine: string }>(
    '/v1/ocr',
    { method: 'POST', body: form(file, mime, 'capture.jpg', { kind }) },
    60000,
  );

export const aiTranscribe = (file: Buffer, mime: string, lang: string) =>
  call<{ text: string; engine: string }>('/v1/stt', { method: 'POST', body: form(file, mime, 'audio.m4a', { lang }) }, 60000);

/**
 * Free hosts put idle services to sleep and take ~1 minute to wake one. While this API is awake
 * (someone is using the app), ping the AI service every 10 minutes so the first question is fast.
 */
export function keepAiAwake(intervalMs = 10 * 60 * 1000) {
  if (!AI_BASE) return;
  const ping = () => fetch(`${AI_BASE}/health`, { signal: AbortSignal.timeout(90000) }).catch(() => {});
  void ping();
  setInterval(ping, intervalMs).unref();
}

/** Diagnostics for /health/ai: reaches the AI service with the shared secret. Never returns secrets. */
export async function aiStatus(): Promise<{ ok: boolean; detail: string; gemini?: unknown }> {
  try {
    const r = await call<{ ok: boolean; gemini?: unknown }>('/v1/ping', { method: 'GET' }, 70000);
    const g = r.gemini;
    const geminiOk = g === undefined || (typeof g === 'object' && g !== null && Object.values(g).every((v) => v === 'ok'));
    return { ok: geminiOk, detail: geminiOk ? 'connected' : 'connected, but Gemini is not accepting requests', gemini: g };
  } catch (e) {
    return { ok: false, detail: (e as Error).message };
  }
}
