export const LISTEN = { silenceMs: 1600, noSpeechMs: 3500, maxMs: 20000, sampleMs: 150 } as const;
export const MAX_AUTO_TURNS = 10;

/** Adaptive silence detector on expo-audio metering (dBFS, about -160..0). */
export function createVad(now = () => Date.now()) {
  const startedAt = now();
  let floor = -60;
  let hasFloor = false;
  let samples = 0;
  let heard = false;
  let lastSpeech = 0;
  return {
    sample(db: number | undefined): 'continue' | 'stop' | 'nospeech' {
      const t = now();
      const level = typeof db === 'number' && isFinite(db) ? db : -160;
      if (samples < 3) {
        if (level > -100) {
          floor = hasFloor ? Math.min(floor, level) : level;
          hasFloor = true;
        }
        samples++;
        return 'continue'; // first ~450 ms = noise floor
      }
      if (level > -100 && (!hasFloor || level < floor)) {
        floor = level;
        hasFloor = true;
      }
      const threshold = Math.min(Math.max(floor + 12, -45), -22);
      const speech = level > threshold;
      if (speech) {
        heard = true;
        lastSpeech = t;
      }
      if (!heard && t - startedAt > LISTEN.noSpeechMs) return 'nospeech';
      if (heard && !speech && t - lastSpeech >= LISTEN.silenceMs) return 'stop';
      if (t - startedAt > LISTEN.maxMs) return heard ? 'stop' : 'nospeech';
      return 'continue';
    },
    heardSpeech: () => heard,
  };
}

type EndKind = 'thanks' | 'bye' | 'stop';

// Closing words in en/kn/hi/te/ta only.
const END_UNITS: readonly [EndKind, readonly string[]][] = [
  [
    'thanks',
    [
      'thank you very much', 'thank you so much', 'thanks a lot', 'thank you', 'thanks', 'thank u', 'thanku', 'thankyou',
      'shukriya', 'dhanyavad', 'dhanyawad', 'bahut dhanyavad',
      'शुक्रिया', 'धन्यवाद', 'बहुत धन्यवाद', 'आभार', 'थैंक्स',
      'ಧನ್ಯವಾದಗಳು', 'ಧನ್ಯವಾದ', 'ತುಂಬಾ ಧನ್ಯವಾದ',
      'ధన్యవాదాలు', 'ధన్యవాదం', 'థాంక్స్',
      'ரொம்ப நன்றி', 'நன்றி',
    ],
  ],
  ['bye', ['goodbye', 'good bye', 'bye bye', 'bye', 'बाय', 'अलविदा', 'ಬೈ', 'బై', 'பை']],
  [
    'stop',
    [
      "that's all", 'thats all', 'that is all', "that's it", 'thats it', 'no more', 'enough', 'stop', 'bas', 'bus', 'bas karo',
      'बस इतना ही', 'बस करो', 'बस', 'हो गया',
      'ಸಾಕು', 'ಅಷ್ಟೇ', 'ಸಾಕು ಬಿಡು',
      'చాలు', 'అంతే',
      'போதும்', 'அவ்வளவுதான்',
    ],
  ],
];

const FILLERS = ['ji', 'जी', 'sir', 'madam', 'bhai', 'भाई', 'so', 'very', 'much', 'बहुत', 'and', 'और', 'ok', 'okay', 'ಸರಿ', 'ठीक है', 'సరే', 'சரி'];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function unitRe(phrases: readonly string[]): RegExp {
  const alts = [...phrases].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  return new RegExp(`(?<![\\p{L}\\p{M}])(?:${alts})(?![\\p{L}\\p{M}])`, 'giu');
}

const UNIT_RES = END_UNITS.map(([, p]) => unitRe(p));
const FILLER_RE = unitRe(FILLERS);

/** True when the sentence is only closing words (thanks, bye, stop) in en/kn/hi/te/ta. */
export function isConversationEnd(text: string): boolean {
  let rest = text.toLowerCase().replace(/[’‘]/g, "'").replace(/[.,!?।"“”]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!rest || rest.split(' ').length > 8) return false;
  let matched = false;
  for (const re of UNIT_RES) {
    rest = rest.replace(re, () => {
      matched = true;
      return ' ';
    });
  }
  rest = rest.replace(FILLER_RE, ' ').replace(/\s+/g, ' ').trim();
  return matched && !rest;
}

export interface SpokenLine {
  text: string;
  at: number;
}

const ECHO_WINDOW_MS = 30_000;
const ECHO_OVERLAP = 0.6;

function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

/** True when most of the heard words appear in something MedNexus said recently. */
export function isEchoOfAssistant(heard: string, spoken: SpokenLine[], now = Date.now()): boolean {
  const heardWords = words(heard);
  if (heardWords.length < 4) return false;
  for (const line of spoken) {
    if (now - line.at > ECHO_WINDOW_MS) continue;
    const said = new Set(words(line.text));
    if (said.size === 0) continue;
    const shared = heardWords.filter((w) => said.has(w)).length;
    if (shared / heardWords.length >= ECHO_OVERLAP) return true;
  }
  return false;
}

/** Keeps the last few lines MedNexus spoke, newest last. */
export function rememberSpoken(list: SpokenLine[], text: string, now = Date.now()): SpokenLine[] {
  return [...list.filter((l) => now - l.at <= ECHO_WINDOW_MS), { text, at: now }].slice(-6);
}
