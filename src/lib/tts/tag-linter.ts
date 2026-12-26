import { EMOTION_TAG_SET, SOUND_TAG_SET } from "@/lib/sarvam/tags";

export type LintSeverity = "error" | "warning" | "hint";

export interface LintIssue {
  severity: LintSeverity;
  code: string;
  message: string;
}

export interface LintResult {
  valid: boolean;
  charCount: number;
  remainingChars: number;
  strippedText: string;
  emotionTags: string[];
  soundTags: string[];
  issues: LintIssue[];
}

export const MAX_BETA_TTS_CHARS = 500;

export function stripExpressiveTags(text: string): string {
  return text
    .replace(/<\/?(?:happy|sad|angry|fear|confused|lust|whisper|shout)>/g, " ")
    .replace(/\[(?:LAUGH|CRY|SIGH|COUGH)\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function lintExpressiveScript(
  text: string,
  languageCode: string
): LintResult {
  const issues: LintIssue[] = [];
  const charCount = text.length;
  const remainingChars = MAX_BETA_TTS_CHARS - charCount;

  if (charCount > MAX_BETA_TTS_CHARS) {
    issues.push({
      severity: "error",
      code: "MAX_CHARS_EXCEEDED",
      message: `Script is ${charCount} characters (${charCount - MAX_BETA_TTS_CHARS} over the 500-char API limit, tags included). Use Auto-Chunk before generating.`,
    });
  }

  const emotionTags: string[] = [];
  const soundTags: string[] = [];

  // Inspect all <...> tokens
  const angleMatches = text.match(/<[^>]*>/g) ?? [];
  for (const token of angleMatches) {
    const inner = token.slice(1, -1).trim();
    const isClosing = inner.startsWith("/");
    const name = isClosing ? inner.slice(1).trim() : inner;

    if (EMOTION_TAG_SET.has(name)) {
      if (!isClosing) emotionTags.push(name);
      continue;
    }

    if (/^(?:speak|break|prosody|emphasis|say-as|phoneme)\b/i.test(name)) {
      issues.push({
        severity: "error",
        code: "SSML_UNSUPPORTED",
        message: `SSML tag "${token}" is not supported and will be read aloud. Use only the 12 supported English tags.`,
      });
    } else if (
      /^(?:div|span|p|br|b|i|em|strong|script|audio)\b/i.test(name)
    ) {
      issues.push({
        severity: "error",
        code: "HTML_UNSUPPORTED",
        message: `HTML tag "${token}" will be spoken as literal words. Remove HTML markup.`,
      });
    } else if (EMOTION_TAG_SET.has(name.toLowerCase())) {
      issues.push({
        severity: "warning",
        code: "TAG_CASE",
        message: `Emotion tag "${token}" should be lowercase (e.g. <${name.toLowerCase()}>).`,
      });
    } else {
      issues.push({
        severity: "error",
        code: "UNKNOWN_EMOTION_TAG",
        message: `Unknown tag "${token}". Only <happy>, <sad>, <angry>, <fear>, <confused>, <lust>, <whisper>, <shout> are supported.`,
      });
    }
  }

  // Inspect all [...] tokens
  const bracketMatches = text.match(/\[[^\]]*\]/g) ?? [];
  for (const token of bracketMatches) {
    const inner = token.slice(1, -1).trim();
    if (inner.startsWith("/")) {
      const closedName = inner.slice(1).trim();
      issues.push({
        severity: "error",
        code: "CLOSED_SOUND_TAG",
        message: `Sound tag "${token}" must never be closed. Remove it — use [${closedName.toUpperCase()}] once where the sound occurs.`,
      });
      continue;
    }
    if (SOUND_TAG_SET.has(inner)) {
      soundTags.push(inner);
      continue;
    }
    if (SOUND_TAG_SET.has(inner.toUpperCase())) {
      issues.push({
        severity: "warning",
        code: "SOUND_TAG_CASE",
        message: `Sound tag "${token}" should be uppercase ([${inner.toUpperCase()}]).`,
      });
    } else {
      issues.push({
        severity: "error",
        code: "UNKNOWN_SOUND_TAG",
        message: `Unsupported sound tag "${token}". It may be spoken aloud. Use only [LAUGH], [CRY], [SIGH], [COUGH].`,
      });
    }
  }

  const strippedText = stripExpressiveTags(text);
  if (strippedText.length === 0) {
    issues.push({
      severity: "error",
      code: "EMPTY_SPOKEN_TEXT",
      message:
        "No spoken words found outside tags. Tag-only requests return HTTP 400.",
    });
  }

  // Sentence-level density warnings
  const sentences = text
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sentence of sentences) {
    const sentEmotions = (
      sentence.match(/<(?:happy|sad|angry|fear|confused|lust|whisper|shout)>/g) ??
      []
    ).length;
    const sentSounds = (sentence.match(/\[(?:LAUGH|CRY|SIGH|COUGH)\]/g) ?? [])
      .length;
    if (sentEmotions > 1) {
      issues.push({
        severity: "warning",
        code: "MULTI_EMOTION_SENTENCE",
        message:
          "More than one emotion tag in the same sentence can dilute performance; split or close tags between shifts.",
      });
      break;
    }
    if (sentSounds > 2) {
      issues.push({
        severity: "warning",
        code: "MULTI_SOUND_SENTENCE",
        message:
          "More than two sound tags in one sentence may be skipped. Limit to 1–2 sounds per sentence.",
      });
      break;
    }
  }

  // Fade risk checks
  if (emotionTags.includes("whisper") && charCount > 180) {
    issues.push({
      severity: "warning",
      code: "WHISPER_FADE_RISK",
      message: `<whisper> fades quickly on longer lines (${charCount} chars). Split into shorter beats (~120–180 chars) and repeat <whisper>.`,
    });
  } else if (emotionTags.length > 0 && charCount > 300) {
    issues.push({
      severity: "warning",
      code: "EMOTION_FADE_RISK",
      message: `Emotion tags can fade over long blocks (${charCount} chars). Consider splitting to 1–2 sentences per request.`,
    });
  }

  // Writing hygiene hints
  if (/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/.test(strippedText)) {
    issues.push({
      severity: "hint",
      code: "SLASH_DATE_HINT",
      message:
        'Numeric slash date detected (e.g. "3/11"). Spell dates out (e.g. "3 November") for cleaner delivery.',
    });
  }

  if (
    /\(\s*(?:whispering|laughing|crying|sighing|shouting|angry|sad|coughing|happy)\s*\)/i.test(
      strippedText
    )
  ) {
    issues.push({
      severity: "hint",
      code: "PAREN_DIRECTION_HINT",
      message:
        "Parenthetical stage directions like (whispering) are spoken aloud. Replace with angle-bracket emotion or bracket sound tags.",
    });
  }

  if (languageCode === "hi-IN" && /^[A-Za-z0-9\s.,!?'"-]+$/.test(strippedText)) {
    issues.push({
      severity: "hint",
      code: "ROMANIZED_INDIC_HINT",
      message:
        "Script is set to Hindi (hi-IN) but contains only Latin text. Native Devanagari script performs best on Sarvam's latest TTS model.",
    });
  }

  const valid = !issues.some((i) => i.severity === "error");
  return {
    valid,
    charCount,
    remainingChars,
    strippedText,
    emotionTags,
    soundTags,
    issues,
  };
}

export const AUTO_FIXABLE_ISSUE_CODES = new Set<string>([
  "TAG_CASE",
  "SOUND_TAG_CASE",
  "CLOSED_SOUND_TAG",
  "SSML_UNSUPPORTED",
  "HTML_UNSUPPORTED",
]);

export function autoFixExpressiveScript(text: string): {
  fixed: string;
  changes: number;
} {
  let changes = 0;

  let out = text.replace(/<([^>]*)>/g, (match, rawInner: string) => {
    const inner = rawInner.trim();
    const isClosing = inner.startsWith("/");
    const name = isClosing ? inner.slice(1).trim() : inner;
    const lower = name.toLowerCase();

    if (EMOTION_TAG_SET.has(name)) return match;
    if (EMOTION_TAG_SET.has(lower)) {
      changes += 1;
      return isClosing ? `</${lower}>` : `<${lower}>`;
    }
    if (
      /^(?:speak|break|prosody|emphasis|say-as|phoneme|div|span|p|br|b|i|em|strong|script|audio)\b/i.test(
        name
      )
    ) {
      changes += 1;
      return " ";
    }
    return match;
  });

  out = out.replace(/\[([^\]]*)\]/g, (match, rawInner: string) => {
    const inner = rawInner.trim();
    if (inner.startsWith("/")) {
      changes += 1;
      return " ";
    }
    if (SOUND_TAG_SET.has(inner)) return match;
    const upper = inner.toUpperCase();
    if (SOUND_TAG_SET.has(upper)) {
      changes += 1;
      return `[${upper}]`;
    }
    return match;
  });

  out = out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;!?।])/g, "$1")
    .trim();

  return { fixed: out, changes };
}
