import { istDayStart } from './schedule';

export type VoiceKey = 'emergency' | 'booked' | 'notBooked' | 'reminded' | 'aiDown' | 'stripUnsure' | 'noDoctor' | 'xraySaved';
type Lang = 'en' | 'kn' | 'hi' | 'te' | 'ta';

const TEXT: Record<VoiceKey, Record<Lang, string>> = {
  xraySaved: {
    en: 'I cannot read X-rays. I saved it, so your family and your doctor can see it.',
    kn: 'ನನಗೆ ಎಕ್ಸ್-ರೇ ಓದಲು ಆಗುವುದಿಲ್ಲ. ಉಳಿಸಿದ್ದೇನೆ, ನಿಮ್ಮ ಮನೆಯವರು ಮತ್ತು ವೈದ್ಯರು ನೋಡಬಹುದು.',
    hi: 'मैं एक्स-रे नहीं पढ़ सकती। मैंने इसे सहेज लिया है, ताकि आपका परिवार और डॉक्टर देख सकें।',
    te: 'నేను ఎక్స్-రే చదవలేను. దాన్ని దాచాను, మీ కుటుంబం మరియు డాక్టర్ చూడగలరు.',
    ta: 'என்னால் எக்ஸ்-ரே படிக்க முடியாது. சேமித்துவிட்டேன், உங்கள் குடும்பத்தினரும் மருத்துவரும் பார்க்கலாம்.',
  },
  emergency: {
    en: 'This may be serious. I am calling your hospital now.',
    kn: 'ಇದು ಗಂಭೀರವಾಗಿರಬಹುದು. ನಾನು ಈಗ ನಿಮ್ಮ ಆಸ್ಪತ್ರೆಗೆ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇನೆ.',
    hi: 'यह गंभीर हो सकता है। मैं अभी आपके अस्पताल को फ़ोन कर रहा हूँ।',
    te: 'ఇది తీవ్రమైనది కావచ్చు. నేను ఇప్పుడే మీ ఆసుపత్రికి కాల్ చేస్తున్నాను.',
    ta: 'இது தீவிரமாக இருக்கலாம். நான் இப்போது உங்கள் மருத்துவமனையை அழைக்கிறேன்.',
  },
  booked: {
    en: 'Done. I booked {doctor} for {day} morning.',
    kn: 'ಆಯ್ತು. {day} ಬೆಳಿಗ್ಗೆ {doctor} ಅವರ ಬಳಿ ಸಮಯ ಕಾಯ್ದಿರಿಸಿದ್ದೇನೆ.',
    hi: 'हो गया। {day} सुबह {doctor} के पास समय बुक कर दिया है।',
    te: 'అయిపోయింది. {day} ఉదయం {doctor} గారి దగ్గర సమయం బుక్ చేశాను.',
    ta: 'முடிந்தது. {day} காலை {doctor} அவர்களிடம் நேரம் பதிவு செய்தேன்.',
  },
  notBooked: {
    en: "Okay, I won't book it.",
    kn: 'ಸರಿ, ನಾನು ಬುಕ್ ಮಾಡುವುದಿಲ್ಲ.',
    hi: 'ठीक है, मैं बुक नहीं करूँगा।',
    te: 'సరే, నేను బుక్ చేయను.',
    ta: 'சரி, நான் பதிவு செய்ய மாட்டேன்.',
  },
  reminded: {
    en: 'Okay. I will ask you again in two days.',
    kn: 'ಸರಿ. ಎರಡು ದಿನದ ನಂತರ ಮತ್ತೆ ಕೇಳುತ್ತೇನೆ.',
    hi: 'ठीक है। दो दिन बाद फिर पूछूँगा।',
    te: 'సరే. రెండు రోజుల తర్వాత మళ్ళీ అడుగుతాను.',
    ta: 'சரி. இரண்டு நாள் கழித்து மீண்டும் கேட்கிறேன்.',
  },
  aiDown: {
    en: 'Sorry, I cannot answer right now. If it is serious, press the red button.',
    kn: 'ಕ್ಷಮಿಸಿ, ಈಗ ನನಗೆ ಉತ್ತರಿಸಲು ಆಗುತ್ತಿಲ್ಲ. ಗಂಭೀರವಾಗಿದ್ದರೆ ಕೆಂಪು ಬಟನ್ ಒತ್ತಿ.',
    hi: 'माफ़ कीजिए, अभी मैं जवाब नहीं दे पा रहा। गंभीर हो तो लाल बटन दबाइए।',
    te: 'క్షమించండి, ఇప్పుడు నేను జవాబు ఇవ్వలేను. తీవ్రంగా ఉంటే ఎరుపు బటన్ నొక్కండి.',
    ta: 'மன்னிக்கவும், இப்போது என்னால் பதில் சொல்ல முடியவில்லை. தீவிரமாக இருந்தால் சிவப்பு பொத்தானை அழுத்துங்கள்.',
  },
  stripUnsure: {
    en: 'I am not sure what this is. Please ask your family.',
    kn: 'ಇದು ಏನು ಅಂತ ನನಗೆ ಖಚಿತವಿಲ್ಲ. ದಯವಿಟ್ಟು ಮನೆಯವರನ್ನು ಕೇಳಿ.',
    hi: 'मुझे पक्का नहीं पता यह क्या है। कृपया घरवालों से पूछिए।',
    te: 'ఇది ఏమిటో నాకు ఖచ్చితంగా తెలియదు. దయచేసి ఇంట్లో వాళ్ళను అడగండి.',
    ta: 'இது என்ன என்று எனக்கு உறுதியாகத் தெரியவில்லை. தயவுசெய்து வீட்டில் உள்ளவர்களிடம் கேளுங்கள்.',
  },
  noDoctor: {
    en: 'You have not added a family doctor yet. Please ask your family to add one.',
    kn: 'ನೀವು ಇನ್ನೂ ಕುಟುಂಬ ವೈದ್ಯರನ್ನು ಸೇರಿಸಿಲ್ಲ. ದಯವಿಟ್ಟು ಮನೆಯವರಿಗೆ ಸೇರಿಸಲು ಹೇಳಿ.',
    hi: 'आपने अभी तक फ़ैमिली डॉक्टर नहीं जोड़ा है। घरवालों से जोड़ने को कहिए।',
    te: 'మీరు ఇంకా ఫ్యామిలీ డాక్టర్‌ను చేర్చలేదు. దయచేసి ఇంట్లో వాళ్ళను చేర్చమని చెప్పండి.',
    ta: 'நீங்கள் இன்னும் குடும்ப மருத்துவரைச் சேர்க்கவில்லை. தயவுசெய்து வீட்டில் உள்ளவர்களிடம் சேர்க்கச் சொல்லுங்கள்.',
  },
};

const TODAY: Record<Lang, string> = { en: 'today', kn: 'ಇಂದು', hi: 'आज', te: 'ఈరోజు', ta: 'இன்று' };
const TOMORROW: Record<Lang, string> = { en: 'tomorrow', kn: 'ನಾಳೆ', hi: 'कल', te: 'రేపు', ta: 'நாளை' };

function normLang(lang: string): Lang {
  return lang === 'kn' || lang === 'hi' || lang === 'te' || lang === 'ta' ? lang : 'en';
}

export function say(key: VoiceKey, lang: string, vars?: Record<string, string>): string {
  let msg = TEXT[key][normLang(lang)];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) msg = msg.replaceAll(`{${k}}`, v);
  }
  return msg;
}

export function formatDay(date: Date, lang: string, now = new Date()): string {
  const l = normLang(lang);
  const diffDays = Math.round((istDayStart(date).getTime() - istDayStart(now).getTime()) / 86400000);
  if (diffDays === 0) return TODAY[l];
  if (diffDays === 1) return TOMORROW[l];
  return new Intl.DateTimeFormat(`${l}-IN`, { weekday: 'long', timeZone: 'Asia/Kolkata' }).format(date);
}

const YES_PHRASES = [
  'yes', 'yeah', 'yep', 'sure', 'ok', 'okay', 'do it', 'book it', 'haan', 'haa', 'han', 'ji',
  'howdu', 'houdu', 'avunu', 'aama', 'aamaa', 'हाँ', 'हां', 'जी', 'ठीक है', 'कर दो',
  'ಹೌದು', 'ಹಾ', 'ಸರಿ', 'ಮಾಡಿ', 'అవును', 'సరే', 'చేయండి', 'ఆ', 'ஆமா', 'ஆமாம்', 'சரி', 'செய்யுங்கள்',
];
const NO_PHRASES = [
  'no', 'nope', "don't", 'dont', 'not now', 'nahi', 'nahin', 'beda', 'illa', 'vaddu', 'ledu',
  'vendam', 'illai', 'नहीं', 'मत', 'ना', 'ಬೇಡ', 'ಇಲ್ಲ', 'వద్దు', 'లేదు', 'వేண்டாம்', 'இல்லை',
];

function cleanVoice(text: string): string {
  return text.toLowerCase().replace(/[.,!?;:'"()[\]{}।]/g, ' ').replace(/\s+/g, ' ').trim();
}

function matchesAny(cleaned: string, phrases: string[]): boolean {
  if (!cleaned) return false;
  const padded = ` ${cleaned} `;
  return phrases.some((p) => padded.includes(` ${p.replace(/'/g, '')} `) || padded.includes(` ${p} `));
}

export function isNo(text: string): boolean {
  return matchesAny(cleanVoice(text), NO_PHRASES);
}

export function isYes(text: string): boolean {
  const c = cleanVoice(text);
  if (matchesAny(c, NO_PHRASES)) return false;
  return matchesAny(c, YES_PHRASES);
}
