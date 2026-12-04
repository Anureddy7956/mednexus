export type Lang = 'kn' | 'hi' | 'te' | 'ta' | 'en';

export const LANGUAGES: { code: Lang; label: string; speechTag: string }[] = [
  { code: 'kn', label: 'ಕನ್ನಡ', speechTag: 'kn-IN' },
  { code: 'hi', label: 'हिंदी', speechTag: 'hi-IN' },
  { code: 'te', label: 'తెలుగు', speechTag: 'te-IN' },
  { code: 'ta', label: 'தமிழ்', speechTag: 'ta-IN' },
  { code: 'en', label: 'English', speechTag: 'en-IN' },
];

const en = {
  greeting: 'Namaskara',
  pressAndSpeak: 'Speak now',
  pressHint: 'Press and tell me how you feel',
  listening: 'Listening…',
  show: 'Show',
  showHint: 'Show symptom / strip',
  sos: 'SOS',
  help: 'Get help',
  todayTablet: 'Today’s tablet',
  tabletTaken: 'Taken',
  markTaken: 'I took it',
  tabHome: 'Home',
  tabSmart: 'Smart',
  tabCamera: 'Camera',
  tabFamily: 'Family',
  tabDoctor: 'Doctor',
  chat: 'Chat',
  dashboard: 'Dashboard',
  askAnything: 'Ask anything…',
  callingHospital: 'Calling City Care Hospital ambulance…',
  trustedHospital: 'Your trusted hospital · 108 if no answer',
  cancel: 'Cancel',
  imSafe: 'I am safe',
};

type Dict = typeof en;

const kn: Dict = {
  ...en,
  greeting: 'ನಮಸ್ಕಾರ',
  pressAndSpeak: 'ಮಾತನಾಡಲು ಒತ್ತಿ',
  pressHint: 'ಒತ್ತಿ, ನಿಮಗೆ ಹೇಗಿದೆ ಎಂದು ಹೇಳಿ',
  listening: 'ಕೇಳುತ್ತಿದೆ…',
  show: 'ತೋರಿಸಿ',
  showHint: 'ಲಕ್ಷಣ / ಸ್ಟ್ರಿಪ್ ತೋರಿಸಿ',
  help: 'ಸಹಾಯ',
  todayTablet: 'ಇಂದಿನ ಮಾತ್ರೆ',
  tabletTaken: 'ತೆಗೆದುಕೊಂಡಿದೆ',
  markTaken: 'ನಾನು ತೆಗೆದುಕೊಂಡೆ',
  tabHome: 'ಮನೆ',
  tabCamera: 'ಕ್ಯಾಮೆರಾ',
  tabFamily: 'ಕುಟುಂಬ',
  tabDoctor: 'ವೈದ್ಯರು',
  cancel: 'ರದ್ದು',
  imSafe: 'ನಾನು ಸುರಕ್ಷಿತ',
};

const hi: Dict = {
  ...en,
  greeting: 'नमस्ते',
  pressAndSpeak: 'बोलने के लिए दबाएँ',
  pressHint: 'दबाएँ और बताइए आप कैसा महसूस कर रहे हैं',
  listening: 'सुन रहा है…',
  show: 'दिखाएँ',
  showHint: 'लक्षण / पत्ता दिखाएँ',
  help: 'मदद',
  todayTablet: 'आज की गोली',
  tabletTaken: 'ले ली',
  markTaken: 'मैंने ले ली',
  tabHome: 'होम',
  tabCamera: 'कैमरा',
  tabFamily: 'परिवार',
  tabDoctor: 'डॉक्टर',
  cancel: 'रद्द करें',
  imSafe: 'मैं सुरक्षित हूँ',
};

const te: Dict = {
  ...en,
  greeting: 'నమస్కారం',
  pressAndSpeak: 'మాట్లాడటానికి నొక్కండి',
  pressHint: 'నొక్కి, మీకు ఎలా ఉందో చెప్పండి',
  listening: 'వింటోంది…',
  show: 'చూపించు',
  showHint: 'లక్షణం / స్ట్రిప్ చూపించండి',
  help: 'సహాయం',
  todayTablet: 'ఈరోజు మాత్ర',
  tabletTaken: 'తీసుకున్నారు',
  markTaken: 'నేను తీసుకున్నాను',
  tabHome: 'హోమ్',
  tabCamera: 'కెమెరా',
  tabFamily: 'కుటుంబం',
  tabDoctor: 'డాక్టర్',
  cancel: 'రద్దు',
  imSafe: 'నేను సురక్షితం',
};

const ta: Dict = {
  ...en,
  greeting: 'வணக்கம்',
  pressAndSpeak: 'பேச அழுத்தவும்',
  pressHint: 'அழுத்தி, உங்களுக்கு எப்படி இருக்கிறது என்று சொல்லுங்கள்',
  listening: 'கேட்கிறது…',
  show: 'காட்டு',
  showHint: 'அறிகுறி / ஸ்ட்ரிப் காட்டவும்',
  help: 'உதவி',
  todayTablet: 'இன்றைய மாத்திரை',
  tabletTaken: 'எடுத்தாயிற்று',
  markTaken: 'நான் எடுத்தேன்',
  tabHome: 'முகப்பு',
  tabCamera: 'கேமரா',
  tabFamily: 'குடும்பம்',
  tabDoctor: 'மருத்துவர்',
  cancel: 'ரத்து',
  imSafe: 'நான் பாதுகாப்பாக இருக்கிறேன்',
};

export const dictionaries: Record<Lang, Dict> = { en, kn, hi, te, ta };
export type TKey = keyof Dict;

export function speechTagFor(lang: Lang): string {
  return LANGUAGES.find((l) => l.code === lang)?.speechTag ?? 'en-IN';
}
