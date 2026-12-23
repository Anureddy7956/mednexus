/**
 * On-device red-flag check (same rules as the backend). Lets the app point to SOS
 * even with no internet. This is a safety net, not a diagnosis.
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

/** "Help!" in any of the five languages: opens SOS straight away, before any AI runs. */
const HELP_CALL = /^\s*(please\s+)?(help|help me|save me|emergency|bachao|madad|ಸಹಾಯ|ಕಾಪಾಡಿ|ಬಚಾವ್|బచావ్|సహాయం|కాపాడండి|உதவி|காப்பாத்து|காப்பாற்று)(?![a-z])/i;

export function isHelpCall(text: string): boolean {
  return HELP_CALL.test(text) || /\b(bachao|madad karo|help me)\b/i.test(text);
}

/** Danger words or a call for help: go to SOS, never wait for the AI. */
export const needsSos = (text: string) => isHelpCall(text) || detectRedFlag(text) !== null;

/** "Stop" / "no" in the five languages: cancels the SOS countdown. */
const STOP_WORD = /\b(stop|cancel|no|don'?t|ruko|ruk jao|band karo|mat karo|nahi|nahin)\b|ರುಕೋ|ನಿಲ್ಲಿಸಿ|ಬೇಡ|ఆపు|ఆపండి|వద్దు|நிறுத்து|வேண்டாம்|रुको|मत|नहीं|बंद/i;

export const isStopWord = (text: string) => STOP_WORD.test(text);

