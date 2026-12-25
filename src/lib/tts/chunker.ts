import { EMOTION_TAG_SET } from "@/lib/sarvam/tags";

const DEFAULT_MAX_CHARS = 480;

/**
 * Tracks the active emotion tag across a text fragment so subsequent chunks
 * preserve delivery without exceeding the 500-char beta TTS limit.
 */
function updateActiveEmotion(
  segment: string,
  currentEmotion: string | null
): string | null {
  let active = currentEmotion;
  const tagRegex = /<(\/?)([a-z]+)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(segment)) !== null) {
    const isClose = match[1] === "/";
    const name = match[2];
    if (!EMOTION_TAG_SET.has(name)) continue;
    if (isClose) {
      if (active === name) active = null;
    } else {
      active = name;
    }
  }
  return active;
}

function splitIntoAtomicUnits(text: string): string[] {
  const raw = text
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return raw.length > 0 ? raw : text.trim() ? [text.trim()] : [];
}

function hardSplitSentence(sentence: string, limit: number): string[] {
  if (sentence.length <= limit) return [sentence];
  const words = sentence.split(/\s+/);
  const parts: string[] = [];
  let buf = "";

  for (const word of words) {
    if (!buf) {
      if (word.length <= limit) {
        buf = word;
      } else {
        // Slice very long unbroken token defensively
        for (let i = 0; i < word.length; i += limit) {
          parts.push(word.slice(i, i + limit));
        }
      }
      continue;
    }
    if (buf.length + 1 + word.length <= limit) {
      buf += " " + word;
    } else {
      parts.push(buf);
      buf = word.length <= limit ? word : word.slice(0, limit);
      if (word.length > limit) {
        for (let i = limit; i < word.length; i += limit) {
          parts.push(word.slice(i, i + limit));
        }
        buf = "";
      }
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

/**
 * Splits a long expressive script on sentence boundaries under `maxChars`,
 * carrying any unclosed `<emotion>` tag forward to the start of the next chunk.
 */
export function chunkExpressiveScript(
  text: string,
  maxChars: number = DEFAULT_MAX_CHARS
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const units = splitIntoAtomicUnits(trimmed);
  const chunks: string[] = [];
  let current = "";
  let activeEmotion: string | null = null;

  for (const unit of units) {
    const startsWithEmotion = /^<(?:happy|sad|angry|fear|confused|lust|whisper|shout)>/.test(
      unit
    );
    const prefix =
      !current && activeEmotion && !startsWithEmotion
        ? `<${activeEmotion}>`
        : "";
    const effectiveLimit = Math.max(40, maxChars - prefix.length);

    if (unit.length > effectiveLimit) {
      if (current) {
        chunks.push(current.trim());
        current = "";
      }
      const pieces = hardSplitSentence(unit, effectiveLimit);
      for (const piece of pieces) {
        const pieceStartsWithEmotion =
          /^<(?:happy|sad|angry|fear|confused|lust|whisper|shout)>/.test(piece);
        const piecePrefix =
          activeEmotion && !pieceStartsWithEmotion ? `<${activeEmotion}>` : "";
        const chunkText = `${piecePrefix}${piece}`.trim();
        chunks.push(chunkText);
        activeEmotion = updateActiveEmotion(piece, activeEmotion);
      }
      continue;
    }

    if (!current) {
      current = `${prefix}${unit}`;
      activeEmotion = updateActiveEmotion(unit, activeEmotion);
      continue;
    }

    const candidate = `${current} ${unit}`;
    if (candidate.length <= maxChars) {
      current = candidate;
      activeEmotion = updateActiveEmotion(unit, activeEmotion);
    } else {
      chunks.push(current.trim());
      const nextPrefix =
        activeEmotion && !startsWithEmotion ? `<${activeEmotion}>` : "";
      current = `${nextPrefix}${unit}`;
      activeEmotion = updateActiveEmotion(unit, activeEmotion);
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
}
