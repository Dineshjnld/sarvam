export type SarvamLanguageCode =
  | "en-IN"
  | "hi-IN"
  | "bn-IN"
  | "ta-IN"
  | "te-IN"
  | "gu-IN"
  | "kn-IN"
  | "ml-IN"
  | "mr-IN"
  | "pa-IN"
  | "od-IN";

export interface SarvamLanguageSpec {
  code: SarvamLanguageCode;
  htmlLang: string;
  name: string;
  nativeName: string;
  script: string;
  defaultSpeaker: string;
  crossLingualFallback: boolean;
  betaNotes?: string;
  sampleLine: string;
}

/**
 * All 11 languages supported by Sarvam's latest TTS model, Bulbul v4 Flash,
 * Mayura translation, Saaras v4 REST STT, and Pronunciation Dictionaries.
 * Odia uses `od-IN` on all four REST APIs used in SwarManch.
 */
export const SARVAM_LANGUAGES: readonly SarvamLanguageSpec[] = [
  {
    code: "en-IN",
    htmlLang: "en",
    name: "English (India)",
    nativeName: "English",
    script: "Latin",
    defaultSpeaker: "aparna_en_companion",
    crossLingualFallback: false,
    sampleLine:
      "<happy>You came back! [LAUGH] I knew the rain wouldn't keep you away.",
  },
  {
    code: "hi-IN",
    htmlLang: "hi",
    name: "Hindi",
    nativeName: "हिन्दी",
    script: "Devanagari",
    defaultSpeaker: "mukul_hi_suspense",
    crossLingualFallback: false,
    sampleLine:
      "<fear>दरवाज़ा... खुला है। मैंने अभी तो ताला लगाया था! <whisper>कोई अंदर है।",
  },
  {
    code: "bn-IN",
    htmlLang: "bn",
    name: "Bengali",
    nativeName: "বাংলা",
    script: "Bengali",
    defaultSpeaker: "bimal_bn_suspense",
    crossLingualFallback: false,
    sampleLine:
      "<sad>বৃষ্টি থেমে গেছে... <whisper>কিন্তু তোমার অপেক্ষা আজও শেষ হলো না। [SIGH]",
  },
  {
    code: "ta-IN",
    htmlLang: "ta",
    name: "Tamil",
    nativeName: "தமிழ்",
    script: "Tamil",
    defaultSpeaker: "gokul_ta_narration",
    crossLingualFallback: false,
    sampleLine:
      "<fear>கடற்கரையில் அந்த விளக்கு... <whisper>இரண்டு மணிக்கு யாரோ அங்கே நிற்கிறார்கள்!",
  },
  {
    code: "te-IN",
    htmlLang: "te",
    name: "Telugu",
    nativeName: "తెలుగు",
    script: "Telugu",
    defaultSpeaker: "kavitha_te_narration",
    crossLingualFallback: false,
    sampleLine:
      "<shout>ఆగండి! <angry>ఈ రహస్యం బయటపడక ముందే సత్యాన్ని చెప్పండి!",
  },
  {
    code: "gu-IN",
    htmlLang: "gu",
    name: "Gujarati",
    nativeName: "ગુજરાતી",
    script: "Gujarati",
    defaultSpeaker: "aparna_en_companion",
    crossLingualFallback: false,
    sampleLine:
      "<happy>વાહ ભાઈ વાહ! [LAUGH] આજ તો અમદાવાદમાં અસલી ઉત્સવનો માહોલ છે!",
  },
  {
    code: "kn-IN",
    htmlLang: "kn",
    name: "Kannada",
    nativeName: "ಕನ್ನಡ",
    script: "Kannada",
    defaultSpeaker: "suchitra_kn_narration",
    crossLingualFallback: false,
    sampleLine:
      "<confused>ಈ ಹಳೆಯ ಗಡಿಯಾರ... ಇನ್ನೂ ನಡೆಯುತ್ತಿದೆಯಾ? <whisper>ನನಗೆ ಏನೋ ವಿಚಿತ್ರ ಅನಿಸುತ್ತಿದೆ.",
  },
  {
    code: "ml-IN",
    htmlLang: "ml",
    name: "Malayalam",
    nativeName: "മലയാളം",
    script: "Malayalam",
    defaultSpeaker: "aparna_en_companion",
    crossLingualFallback: true,
    betaNotes:
      "Uses cross-lingual voice routing on Sarvam's latest TTS model (set language_code explicitly).",
    sampleLine:
      "<sad>മഴ പെയ്യുകയാണ്... [SIGH] പഴയ കത്തുകൾ ഇന്നും ഈ മേശപ്പുറത്തുണ്ട്.",
  },
  {
    code: "mr-IN",
    htmlLang: "mr",
    name: "Marathi",
    nativeName: "मराठी",
    script: "Devanagari",
    defaultSpeaker: "mrunal_mr_narration",
    crossLingualFallback: false,
    sampleLine:
      "<happy>अरे वा! [LAUGH] पुण्याची ही संध्याकाळ आणि गरमागरम चहा, काय भारी वाटतंय!",
  },
  {
    code: "pa-IN",
    htmlLang: "pa",
    name: "Punjabi",
    nativeName: "ਪੰਜਾਬੀ",
    script: "Gurmukhi",
    defaultSpeaker: "harpreet_pa_narration",
    crossLingualFallback: false,
    sampleLine:
      "<shout>ਓ ਬੱਲੇ ਬੱਲੇ! [LAUGH] ਆਖਰੀ ਗੇਂਦ ਤੇ ਛੱਕਾ ਮਾਰ ਕੇ ਜਿੱਤ ਪੱਕੀ ਕਰ ਦਿੱਤੀ!",
  },
  {
    code: "od-IN",
    htmlLang: "or",
    name: "Odia",
    nativeName: "ଓଡ଼ିଆ",
    script: "Odia",
    defaultSpeaker: "aparna_en_companion",
    crossLingualFallback: true,
    betaNotes:
      "Uses cross-lingual voice routing on Sarvam's latest TTS model (uses od-IN; Flash-only Odia voices are rejected).",
    sampleLine:
      "<happy>ନମସ୍କାର! [LAUGH] ପୁରୀ ସମୁଦ୍ର କୂଳର ଏହି ସକାଳ ସତରେ ବହୁତ ସୁନ୍ଦର!",
  },
] as const;

export const LANGUAGE_BY_CODE: Record<SarvamLanguageCode, SarvamLanguageSpec> =
  Object.fromEntries(
    SARVAM_LANGUAGES.map((lang) => [lang.code, lang])
  ) as Record<SarvamLanguageCode, SarvamLanguageSpec>;

export function isValidLanguageCode(code: string): code is SarvamLanguageCode {
  return Object.prototype.hasOwnProperty.call(LANGUAGE_BY_CODE, code);
}
