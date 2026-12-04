/**
 * Server-side red-flag check (the mobile app runs the same check offline).
 * Runs BEFORE the AI so an emergency never depends on a model's judgement.
 */
const RED_FLAGS: { pattern: RegExp; reason: string }[] = [
  { pattern: /chest\s*(pain|tight|pressure)|सीने में दर्द|ಎದೆ\s*ನೋವು|ఛాతీ\s*నొప్పి|நெஞ்சு\s*வலி/i, reason: 'chest pain' },
  { pattern: /can'?t\s*breathe|breathless|short(ness)? of breath|सांस|ಉಸಿರು|ఊపిరి|மூச்சு/i, reason: 'breathing difficulty' },
  { pattern: /unconscious|fainted|not\s*waking|बेहोश|ಪ್ರಜ್ಞೆ|స్పృహ|மயக்கம்/i, reason: 'unconsciousness' },
  { pattern: /face\s*droop|slurred|stroke|one side (weak|numb)|लकवा/i, reason: 'possible stroke signs' },
  { pattern: /heavy\s*bleeding|bleeding (a lot|heavily)|खून बह/i, reason: 'heavy bleeding' },
  { pattern: /seizure|fits|convulsion|दौरा/i, reason: 'seizure' },
  { pattern: /suicid|kill myself|end my life/i, reason: 'self-harm risk' },
];

export function detectRedFlag(text: string): string | null {
  for (const f of RED_FLAGS) if (f.pattern.test(text)) return f.reason;
  return null;
}
