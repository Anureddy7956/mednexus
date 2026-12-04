import { env } from '../config/env';

/**
 * Client for the Python AI service (Gemini, OCR, Whisper).
 * The Gemini key lives ONLY in the AI service; this backend authenticates to it
 * with a shared secret, and the mobile app never talks to it directly.
 */
export class AiUnavailable extends Error {}

async function call<T>(path: string, init: RequestInit, timeoutMs = 30000): Promise<T> {
  if (!env.AI_SERVICE_URL) throw new AiUnavailable('AI service not configured');
  const res = await fetch(`${env.AI_SERVICE_URL}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), 'X-Internal-Secret': env.AI_SERVICE_SECRET },
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((e) => {
    throw new AiUnavailable(`AI service unreachable: ${(e as Error).message}`);
  });
  if (res.status === 503) throw new AiUnavailable('AI model not configured');
  if (!res.ok) throw new Error(`AI service error ${res.status}`);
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

export const aiChat = (body: {
  lang: string;
  messages: { role: 'user' | 'assistant'; text: string }[];
  input: string;
  patient_context: string;
}) =>
  call<ChatAiResult>('/v1/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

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
