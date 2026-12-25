import { unzipSync, strFromU8 } from "fflate";
import { SarvamAIClient } from "sarvamai";
import type { SarvamLanguageCode } from "@/lib/sarvam/languages";
import { analyzeWavBuffer } from "@/lib/audio/wav";
import { stripExpressiveTags } from "@/lib/tts/tag-linter";
import type {
  ClonedVoiceSummary,
  CoworkAgentSummary,
  DictateResult,
  DocAiParseResult,
  PrismVerdict,
  TakeResult,
  VoiceAgentTurnResult,
  WatermarkResult,
  WordTimestamp,
} from "@/lib/types";

const SARVAM_BASE = "https://api.sarvam.ai";
const COWORK_BASE = "https://chat.sarvamclaw.sarvam.ai";
const TTS_TIMEOUT_MS = 55_000;

export interface TokenFactoryModelOption {
  id: string;
  label: string;
  family: "Sarvam" | "Token Factory";
  note: string;
}

export const TOKEN_FACTORY_CHAT_MODELS: readonly TokenFactoryModelOption[] = [
  {
    id: "sarvam-105b",
    label: "Sarvam 105B (flagship Indic MoE)",
    family: "Sarvam",
    note: "Best native Indic reasoning & dramatic dialogue",
  },
  {
    id: "glm5.3-flash",
    label: "GLM-5.3 Flash (Token Factory)",
    family: "Token Factory",
    note: "Fast, ultra-low-cost script drafting",
  },
  {
    id: "gemma4",
    label: "Gemma 4 31B (Token Factory)",
    family: "Token Factory",
    note: "Low-latency open-weight alternative",
  },
  {
    id: "deepseekv4.1-flash-1214",
    label: "DeepSeek V4.1 Flash 1214 (Token Factory)",
    family: "Token Factory",
    note: "Long-context reasoning checkpoint",
  },
  {
    id: "qwen38-27b",
    label: "Qwen 3.8 27B (Token Factory)",
    family: "Token Factory",
    note: "Balanced mid-size multilingual writer",
  },
] as const;

export interface TtsSynthesisInput {
  apiKey: string;
  model: string;
  targetModel: "beta" | "flash";
  text: string;
  languageCode: SarvamLanguageCode;
  speaker: string;
  pace?: number;
  pitch?: number;
  loudness?: number;
  speechSampleRate?: number;
  outputAudioCodec?: string;
  dictId?: string;
  takeIndex: number;
}

function codecToMime(codec: string): string {
  switch (codec) {
    case "mp3":
      return "audio/mpeg";
    case "aac":
      return "audio/aac";
    case "flac":
      return "audio/flac";
    case "opus":
      return "audio/ogg";
    case "wav":
    default:
      return "audio/wav";
  }
}

function parseWarningsHeader(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((item) =>
        typeof item === "string" ? item : JSON.stringify(item)
      );
    }
    return [String(parsed)];
  } catch {
    return [raw];
  }
}

function extractApiError(
  status: number,
  bodyText: string
): {
  error: string;
  errorCode?: string;
  requestId?: string;
  failureReasons?: string[];
  failedChecks?: string[];
} {
  try {
    const parsed = JSON.parse(bodyText);
    const errObj = parsed?.error ?? parsed;
    const failureReasons = Array.isArray(parsed?.failure_reasons)
      ? parsed.failure_reasons.map(String)
      : Array.isArray(errObj?.failure_reasons)
      ? errObj.failure_reasons.map(String)
      : undefined;
    const failedChecks = Array.isArray(parsed?.failed_checks)
      ? parsed.failed_checks.map(String)
      : Array.isArray(errObj?.failed_checks)
      ? errObj.failed_checks.map(String)
      : undefined;

    return {
      error:
        typeof errObj?.message === "string"
          ? errObj.message
          : typeof parsed?.message === "string"
          ? parsed.message
          : typeof errObj === "string"
          ? errObj
          : `Sarvam API returned HTTP ${status}`,
      errorCode: typeof errObj?.code === "string" ? errObj.code : undefined,
      requestId:
        typeof errObj?.request_id === "string"
          ? errObj.request_id
          : typeof parsed?.request_id === "string"
          ? parsed.request_id
          : undefined,
      failureReasons,
      failedChecks,
    };
  } catch {
    return {
      error: bodyText.slice(0, 400) || `Sarvam API returned HTTP ${status}`,
    };
  }
}

export function createSarvamSdkClient(apiKey: string): SarvamAIClient {
  return new SarvamAIClient({
    apiSubscriptionKey: apiKey,
  });
}

function buildTtsPayload(input: TtsSynthesisInput, defaultCodec: string) {
  const codec = input.outputAudioCodec || defaultCodec;
  const payload: Record<string, unknown> = {
    text: input.text,
    language_code: input.languageCode,
    model: input.model,
    speaker: input.speaker,
    output_audio_codec: codec,
  };
  if (typeof input.pace === "number") payload.pace = input.pace;
  if (typeof input.pitch === "number") payload.pitch = input.pitch;
  if (typeof input.loudness === "number") payload.loudness = input.loudness;
  if (typeof input.speechSampleRate === "number") {
    payload.speech_sample_rate = input.speechSampleRate;
  } else if (codec === "opus") {
    payload.speech_sample_rate = 24000;
  }
  if (input.dictId && input.dictId.trim()) {
    payload.dict_id = input.dictId.trim();
  }
  return { payload, codec };
}

export async function synthesizeTtsRest(
  input: TtsSynthesisInput
): Promise<TakeResult> {
  const start = Date.now();
  const { payload, codec } = buildTtsPayload(input, "wav");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TTS_TIMEOUT_MS);

  try {
    const res = await fetch(`${SARVAM_BASE}/text-to-speech`, {
      method: "POST",
      headers: {
        "api-subscription-key": input.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    const retryAfter = res.headers.get("retry-after") ?? undefined;
    const headerReqId =
      res.headers.get("x-request-id") ?? res.headers.get("request-id") ?? undefined;

    if (!res.ok) {
      const text = await res.text();
      const parsedErr = extractApiError(res.status, text);
      return {
        takeIndex: input.takeIndex,
        ok: false,
        httpStatus: res.status,
        targetModel: input.targetModel,
        transport: "rest",
        codec,
        mimeType: codecToMime(codec),
        requestId: parsedErr.requestId ?? headerReqId,
        warnings: parseWarningsHeader(res.headers.get("x-tts-warnings")),
        latencyMs,
        retryAfter,
        error: parsedErr.error,
        errorCode: parsedErr.errorCode,
      };
    }

    const data = await res.json();
    const audioBase64: string | undefined = Array.isArray(data?.audios)
      ? data.audios[0]
      : undefined;
    const bodyWarnings: string[] = Array.isArray(data?.warnings)
      ? data.warnings.map((w: unknown) =>
          typeof w === "string" ? w : JSON.stringify(w)
        )
      : [];
    const headerWarnings = parseWarningsHeader(res.headers.get("x-tts-warnings"));
    const warnings = Array.from(new Set([...bodyWarnings, ...headerWarnings]));
    const requestId: string | undefined =
      typeof data?.request_id === "string" ? data.request_id : headerReqId;

    let acousticMetrics = null;
    if (audioBase64 && codec === "wav") {
      acousticMetrics = analyzeWavBuffer(Buffer.from(audioBase64, "base64"));
    }

    return {
      takeIndex: input.takeIndex,
      ok: Boolean(audioBase64),
      httpStatus: res.status,
      targetModel: input.targetModel,
      transport: "rest",
      codec,
      mimeType: codecToMime(codec),
      audioBase64,
      requestId,
      warnings,
      latencyMs,
      acousticMetrics,
      error: audioBase64 ? undefined : "API returned HTTP 200 without audio data.",
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message =
      err instanceof Error && err.name === "AbortError"
        ? `Request timed out after ${Math.round(TTS_TIMEOUT_MS / 1000)}s.`
        : err instanceof Error
        ? err.message
        : "Unknown network error calling TTS REST endpoint.";
    return {
      takeIndex: input.takeIndex,
      ok: false,
      httpStatus: 0,
      targetModel: input.targetModel,
      transport: "rest",
      codec,
      mimeType: codecToMime(codec),
      warnings: [],
      latencyMs,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function synthesizeTtsStream(
  input: TtsSynthesisInput
): Promise<TakeResult> {
  const start = Date.now();
  const { payload, codec } = buildTtsPayload(input, "mp3");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TTS_TIMEOUT_MS);

  try {
    const res = await fetch(`${SARVAM_BASE}/text-to-speech/stream`, {
      method: "POST",
      headers: {
        "api-subscription-key": input.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const retryAfter = res.headers.get("retry-after") ?? undefined;
    const requestId =
      res.headers.get("x-request-id") ?? res.headers.get("request-id") ?? undefined;
    const warnings = parseWarningsHeader(res.headers.get("x-tts-warnings"));

    if (!res.ok) {
      const text = await res.text();
      const parsedErr = extractApiError(res.status, text);
      return {
        takeIndex: input.takeIndex,
        ok: false,
        httpStatus: res.status,
        targetModel: input.targetModel,
        transport: "stream",
        codec,
        mimeType: codecToMime(codec),
        requestId: parsedErr.requestId ?? requestId,
        warnings,
        latencyMs: Date.now() - start,
        retryAfter,
        error: parsedErr.error,
        errorCode: parsedErr.errorCode,
      };
    }

    const reader = res.body?.getReader();
    if (!reader) {
      return {
        takeIndex: input.takeIndex,
        ok: false,
        httpStatus: res.status,
        targetModel: input.targetModel,
        transport: "stream",
        codec,
        mimeType: codecToMime(codec),
        requestId,
        warnings,
        latencyMs: Date.now() - start,
        error: "Streaming response returned no readable body.",
      };
    }

    const chunks: Uint8Array[] = [];
    let ttfbMs: number | undefined;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        if (ttfbMs === undefined) ttfbMs = Date.now() - start;
        chunks.push(value);
      }
    }

    const totalMs = Date.now() - start;
    const fullBuffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const acousticMetrics =
      codec === "wav" ? analyzeWavBuffer(fullBuffer) : null;

    return {
      takeIndex: input.takeIndex,
      ok: fullBuffer.length > 0,
      httpStatus: res.status,
      targetModel: input.targetModel,
      transport: "stream",
      codec,
      mimeType: codecToMime(codec),
      audioBase64: fullBuffer.toString("base64"),
      requestId,
      warnings,
      latencyMs: totalMs,
      ttfbMs: ttfbMs ?? totalMs,
      acousticMetrics,
      error:
        fullBuffer.length > 0
          ? undefined
          : "Streaming endpoint returned 0 audio bytes.",
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message =
      err instanceof Error && err.name === "AbortError"
        ? `Stream timed out after ${Math.round(TTS_TIMEOUT_MS / 1000)}s.`
        : err instanceof Error
        ? err.message
        : "Unknown network error calling TTS stream endpoint.";
    return {
      takeIndex: input.takeIndex,
      ok: false,
      httpStatus: 0,
      targetModel: input.targetModel,
      transport: "stream",
      codec,
      mimeType: codecToMime(codec),
      warnings: [],
      latencyMs,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface GeneratedBeatRaw {
  character: string;
  speaker: string;
  text: string;
  pauseAfterMs: number;
  directionNote: string;
}

export async function generateSceneWithSarvam105B(params: {
  apiKey: string;
  prompt: string;
  languageCode: SarvamLanguageCode;
  genre: string;
  beatCount: number;
  allowedSpeakers: string[];
  model?: string;
}): Promise<{ beats: GeneratedBeatRaw[]; requestId?: string; modelUsed: string }> {
  const modelUsed = params.model?.trim() || "sarvam-105b";
  const systemPrompt = `You are an expert Indian audio drama director writing scripts for Sarvam's latest expressive TTS model.
Return ONLY a strict JSON object with shape:
{
  "beats": [
    {
      "character": "Name",
      "speaker": "one of the allowed speaker IDs",
      "text": "expressive spoken line under 420 characters",
      "pauseAfterMs": 350,
      "directionNote": "short cue"
    }
  ]
}

CRITICAL RULES:
- Language code is "${params.languageCode}". Write dialogue in its NATIVE script (never romanize Indic words; even in English lines keep Indian proper nouns in native script if natural).
- Write dates/numbers as words (e.g. "3 November", not "3/11").
- Use ONLY these 8 emotion tags (English, lowercase): <happy>, <sad>, <angry>, <fear>, <confused>, <lust>, <whisper>, <shout>. You may close them (e.g. </whisper>).
- Use ONLY these 4 sound tags (English, uppercase, NEVER closed): [LAUGH], [CRY], [SIGH], [COUGH].
- Do NOT use SSML, HTML, Markdown, or parenthetical stage directions like (whispering).
- Keep at most 1 emotion tag and 1-2 sound tags per sentence.
- Keep EVERY beat text strictly <= 420 characters (tags included).
- Pick speakers ONLY from this list: ${params.allowedSpeakers.join(", ")}.
- Produce exactly ${params.beatCount} dramatic beats.`;

  const needsReasoningOff =
    modelUsed === "sarvam-105b" || modelUsed.startsWith("deepseekv4.1");

  const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
    method: "POST",
    headers: {
      "api-subscription-key": params.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: modelUsed,
      temperature: modelUsed === "sarvam-105b" ? 0.6 : 0.7,
      max_tokens: 1800,
      ...(needsReasoningOff ? { reasoning_effort: "none" } : {}),
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `Genre: ${params.genre}\nLanguage: ${params.languageCode}\nDirector brief: ${params.prompt}`,
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    const parsed = extractApiError(res.status, errText);
    throw new Error(parsed.error);
  }

  const data = await res.json();
  const content: string = data?.choices?.[0]?.message?.content ?? "";
  const cleaned = content
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const jsonStart = cleaned.indexOf("{");
  const jsonEnd = cleaned.lastIndexOf("}");
  if (jsonStart < 0 || jsonEnd <= jsonStart) {
    throw new Error(`${modelUsed} did not return valid JSON beats.`);
  }

  const parsed = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1));
  const rawBeats: unknown[] = Array.isArray(parsed?.beats) ? parsed.beats : [];
  const allowed = new Set(params.allowedSpeakers);

  const beats: GeneratedBeatRaw[] = rawBeats
    .slice(0, params.beatCount)
    .map((item, idx) => {
      const b = item as Record<string, unknown>;
      const chosenSpeaker =
        typeof b.speaker === "string" && allowed.has(b.speaker)
          ? b.speaker
          : params.allowedSpeakers[idx % params.allowedSpeakers.length];
      return {
        character:
          typeof b.character === "string" && b.character.trim()
            ? b.character.trim()
            : `Speaker ${idx + 1}`,
        speaker: chosenSpeaker,
        text: typeof b.text === "string" ? b.text.trim().slice(0, 480) : "",
        pauseAfterMs:
          typeof b.pauseAfterMs === "number"
            ? Math.max(100, Math.min(2000, Math.round(b.pauseAfterMs)))
            : 350,
        directionNote:
          typeof b.directionNote === "string" ? b.directionNote.trim() : "",
      };
    })
    .filter((b) => b.text.length > 0);

  return {
    beats,
    modelUsed,
    requestId: typeof data?.id === "string" ? data.id : undefined,
  };
}

/**
 * Computes cosine similarity between expected script and STT transcript using
 * Token Factory's serverless `embeddinggemma-2` (768-dim unit-length vectors).
 */
export async function computeSemanticSimilarityWithEmbeddingGemma(params: {
  apiKey: string;
  reference: string;
  hypothesis: string;
}): Promise<number> {
  const refClean = stripExpressiveTags(params.reference);
  const hypClean = params.hypothesis.trim();
  if (!refClean || !hypClean) return 0;

  const res = await fetch(`${SARVAM_BASE}/v2/embeddings`, {
    method: "POST",
    headers: {
      "api-subscription-key": params.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "embeddinggemma-2",
      input: [
        `task: sentence similarity | query: ${refClean}`,
        `task: sentence similarity | query: ${hypClean}`,
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    const parsed = extractApiError(res.status, errText);
    throw new Error(parsed.error);
  }

  const data = await res.json();
  const vecA: number[] = data?.data?.[0]?.embedding ?? [];
  const vecB: number[] = data?.data?.[1]?.embedding ?? [];
  if (vecA.length === 0 || vecA.length !== vecB.length) {
    throw new Error("EmbeddingGemma 2 returned invalid vectors.");
  }

  let dot = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
  }
  return Math.max(0, Math.min(1, Number(dot.toFixed(4))));
}

/**
 * Translates an expressive beat with Mayura or Sarvam Translate while
 * preserving English emotion & sound tags in place via placeholders.
 */
export async function localizeBeatWithMayura(params: {
  apiKey: string;
  text: string;
  sourceLanguageCode: SarvamLanguageCode | "auto";
  targetLanguageCode: SarvamLanguageCode;
  model?: "mayura:v1" | "sarvam-translate:v1";
  mode?: "formal" | "modern-colloquial" | "classic-colloquial" | "code-mixed";
}): Promise<{ translatedText: string; requestId?: string; modelUsed: string }> {
  const modelUsed =
    params.model === "sarvam-translate:v1"
      ? "sarvam-translate:v1"
      : "mayura:v1";
  const effectiveMode =
    modelUsed === "sarvam-translate:v1"
      ? "formal"
      : params.mode ?? "modern-colloquial";

  const tokens: string[] = [];
  const masked = params.text.replace(
    /<\/?(?:happy|sad|angry|fear|confused|lust|whisper|shout)>|\[(?:LAUGH|CRY|SIGH|COUGH)\]/g,
    (match) => {
      const idx = tokens.push(match) - 1;
      return ` __TAG_${idx}__ `;
    }
  );

  const parts = masked.split(/(__TAG_\d+__)/g);
  const client = createSarvamSdkClient(params.apiKey);
  let lastReqId: string | undefined;
  const outputParts: string[] = [];

  for (const part of parts) {
    const tagMatch = /^__TAG_(\d+)__$/.exec(part);
    if (tagMatch) {
      outputParts.push(tokens[Number(tagMatch[1])]);
      continue;
    }
    const prose = part.trim();
    if (!prose) continue;
    const response = await client.text.translate({
      input: prose,
      source_language_code: params.sourceLanguageCode,
      target_language_code: params.targetLanguageCode,
      model: modelUsed,
      mode: effectiveMode,
    });
    lastReqId = response.request_id ?? lastReqId;
    outputParts.push(response.translated_text.trim());
  }

  const joined = outputParts
    .join(" ")
    .replace(/(<(?:happy|sad|angry|fear|confused|lust|whisper|shout)>)\s+/g, "$1")
    .replace(/\s+(<\/(?:happy|sad|angry|fear|confused|lust|whisper|shout)>)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  return { translatedText: joined, requestId: lastReqId, modelUsed };
}

export async function transcribeWithSaaras(params: {
  apiKey: string;
  audioBuffer: Buffer;
  filename: string;
  mimeType: string;
  languageCode: SarvamLanguageCode | "unknown";
  mode?: "transcribe" | "verbatim" | "codemix" | "translit" | "translate";
  withWordTimestamps?: boolean;
}): Promise<{
  transcript: string;
  words: WordTimestamp[];
  languageCode?: string;
  requestId?: string;
}> {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(params.audioBuffer)], {
    type: params.mimeType || "audio/wav",
  });
  form.append("file", blob, params.filename || "audio.wav");
  form.append("model", "saaras:v4");
  form.append("mode", params.mode ?? "verbatim");
  form.append("language_code", params.languageCode);
  if (params.withWordTimestamps !== false) {
    form.append("timestamp_granularity", "word");
  }

  const res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
    method: "POST",
    headers: {
      "api-subscription-key": params.apiKey,
    },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text();
    const parsed = extractApiError(res.status, errText);
    throw new Error(parsed.error);
  }

  const data = await res.json();
  const words: WordTimestamp[] = Array.isArray(data?.words)
    ? data.words.map((w: Record<string, unknown>) => ({
        text: String(w.text ?? ""),
        start: Number(w.start ?? 0),
        end: Number(w.end ?? 0),
      }))
    : [];

  return {
    transcript: String(data?.transcript ?? ""),
    words,
    languageCode:
      typeof data?.language_code === "string" ? data.language_code : undefined,
    requestId:
      typeof data?.request_id === "string" ? data.request_id : undefined,
  };
}

/**
 * Calls Sarvam Dictate (`POST /v2/dictate` — no trailing slash!).
 * Note: Odia uses `or-IN` on Dictate (vs `od-IN` on TTS/STT REST/Mayura/DocAI).
 */
export async function dictateAudio(params: {
  apiKey: string;
  audioBuffer: Buffer;
  filename: string;
  mimeType: string;
  languageCode?: SarvamLanguageCode | "auto";
  mode?: "transcribe" | "codemix" | "translit";
  stylePreset?: "clean" | "formal" | "casual" | "message";
  styleRules?: string;
  vocabulary?: Array<{ word: string; sounds_like?: string[]; description?: string }>;
}): Promise<DictateResult> {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(params.audioBuffer)], {
      type: params.mimeType || "audio/webm",
    }),
    params.filename || "dictation.webm"
  );

  if (params.languageCode && params.languageCode !== "auto") {
    const mappedLang =
      params.languageCode === "od-IN" ? "or-IN" : params.languageCode;
    form.append("language_code", mappedLang);
  }
  if (params.mode) {
    form.append("mode", params.mode);
  }
  if (params.stylePreset || params.styleRules?.trim()) {
    const styleObj: Record<string, string> = {};
    if (params.stylePreset) styleObj.preset = params.stylePreset;
    if (params.styleRules?.trim()) styleObj.rules = params.styleRules.trim();
    form.append("style", JSON.stringify(styleObj));
  }
  if (params.vocabulary && params.vocabulary.length > 0) {
    form.append("vocabulary", JSON.stringify(params.vocabulary));
  }

  // Exact path without trailing slash per Dictate docs
  const res = await fetch(`${SARVAM_BASE}/v2/dictate`, {
    method: "POST",
    headers: {
      "api-subscription-key": params.apiKey,
    },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text();
    const parsed = extractApiError(res.status, errText);
    throw new Error(parsed.error);
  }

  const data = await res.json();
  return {
    transcript: String(data?.transcript ?? ""),
    text: String(data?.text ?? data?.transcript ?? ""),
    degraded: data?.degraded ? String(data.degraded) : null,
    model: typeof data?.model === "string" ? data.model : undefined,
    requestId:
      res.headers.get("x-request-id") ??
      (typeof data?.request_id === "string" ? data.request_id : undefined),
  };
}

/**
 * Fetches & unzips Markdown output from a completed Document AI Parse job.
 */
async function extractDocAiMarkdown(
  apiKey: string,
  jobId: string
): Promise<{ markdown: string; pageCount?: number }> {
  const dlRes = await fetch(`${SARVAM_BASE}/doc-ai/v1/job/${jobId}/download-url`, {
    method: "GET",
    headers: { "api-subscription-key": apiKey },
  });
  if (!dlRes.ok) {
    const txt = await dlRes.text();
    throw new Error(extractApiError(dlRes.status, txt).error);
  }
  const dlData = await dlRes.json();
  const downloadUrl = String(dlData?.url ?? "");
  if (!downloadUrl) {
    throw new Error("Document AI did not return a download URL.");
  }

  const zipRes = await fetch(downloadUrl);
  if (!zipRes.ok) {
    throw new Error(`Failed to download Document AI output (${zipRes.status}).`);
  }
  const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
  const files = unzipSync(zipBytes);
  const mdEntries = Object.keys(files).filter((k) => k.endsWith(".md"));
  const markdown = mdEntries
    .sort()
    .map((k) => strFromU8(files[k]))
    .join("\n\n---\n\n")
    .trim();

  let pageCount: number | undefined;
  const manifestKey = Object.keys(files).find((k) => k.endsWith("manifest.json"));
  if (manifestKey) {
    try {
      const manifest = JSON.parse(strFromU8(files[manifestKey]));
      if (typeof manifest?.page_count === "number") {
        pageCount = manifest.page_count;
      } else if (Array.isArray(manifest?.pages)) {
        pageCount = manifest.pages.length;
      }
    } catch {
      // Optional metadata
    }
  }

  return { markdown, pageCount };
}

export async function pollDocAiJob(
  apiKey: string,
  jobId: string
): Promise<DocAiParseResult> {
  const statusRes = await fetch(`${SARVAM_BASE}/doc-ai/v1/job/${jobId}/status`, {
    method: "GET",
    headers: { "api-subscription-key": apiKey },
  });
  if (!statusRes.ok) {
    const txt = await statusRes.text();
    throw new Error(extractApiError(statusRes.status, txt).error);
  }
  const st = await statusRes.json();
  const status = String(st?.status ?? "pending");

  if (status === "completed" || status === "partially_completed") {
    const extracted = await extractDocAiMarkdown(apiKey, jobId);
    return {
      jobId,
      status,
      markdown: extracted.markdown,
      pageCount: extracted.pageCount,
    };
  }
  if (status === "failed" || status === "rejected") {
    return {
      jobId,
      status,
      error: `Document AI job ended with status: ${status}`,
    };
  }
  return { jobId, status };
}

export async function parseDocumentWithDocAi(params: {
  apiKey: string;
  fileBuffer: Buffer;
  filename: string;
  mimeType: string;
  languageCode: SarvamLanguageCode;
  maxWaitMs?: number;
}): Promise<DocAiParseResult> {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(params.fileBuffer)], {
      type: params.mimeType || "application/pdf",
    }),
    params.filename || "document.pdf"
  );
  form.append("language", params.languageCode);
  form.append("output_format", "md");

  const startRes = await fetch(`${SARVAM_BASE}/doc-ai/v1/job/parse`, {
    method: "POST",
    headers: {
      "api-subscription-key": params.apiKey,
    },
    body: form,
  });

  if (!startRes.ok) {
    const errText = await startRes.text();
    throw new Error(extractApiError(startRes.status, errText).error);
  }

  const job = await startRes.json();
  const jobId = String(job?.job_id ?? "");
  if (!jobId) {
    throw new Error("Document AI Parse did not return a job_id.");
  }

  const deadline = Date.now() + (params.maxWaitMs ?? 42_000);
  while (Date.now() < deadline) {
    const poll = await pollDocAiJob(params.apiKey, jobId);
    if (poll.status !== "pending" && poll.status !== "processing" && poll.status !== "running") {
      return poll;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }

  return { jobId, status: "pending" };
}

/**
 * Content Studio: Instant Voice Cloning & Watermark Detection
 */
export async function listClonedVoices(
  apiKey: string
): Promise<ClonedVoiceSummary[]> {
  const res = await fetch(`${SARVAM_BASE}/voices`, {
    method: "GET",
    headers: { "api-subscription-key": apiKey },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(extractApiError(res.status, txt).error);
  }
  const data = await res.json();
  const items: unknown[] = Array.isArray(data?.voices)
    ? data.voices
    : Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data)
    ? data
    : [];

  return items.map((item) => {
    const v = item as Record<string, unknown>;
    return {
      id: String(v.id ?? v.voice_id ?? ""),
      name: String(v.name ?? "Unnamed voice"),
      language: typeof v.language === "string" ? v.language : undefined,
      gender: typeof v.gender === "string" ? v.gender : undefined,
      accent: typeof v.accent === "string" ? v.accent : undefined,
      referenceText:
        typeof v.reference_text === "string" ? v.reference_text : undefined,
    };
  });
}

export async function createClonedVoice(params: {
  apiKey: string;
  fileBuffer: Buffer;
  filename: string;
  mimeType: string;
  name: string;
  languageCode: SarvamLanguageCode;
}): Promise<{
  ok: boolean;
  status: number;
  voiceId?: string;
  referenceText?: string;
  error?: string;
  failureReasons?: string[];
  failedChecks?: string[];
}> {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(params.fileBuffer)], {
      type: params.mimeType || "audio/wav",
    }),
    params.filename || "reference.wav"
  );
  form.append("name", params.name.trim() || "swarmanch-voice");
  form.append("language", params.languageCode);

  const res = await fetch(`${SARVAM_BASE}/voices/create`, {
    method: "POST",
    headers: { "api-subscription-key": params.apiKey },
    body: form,
  });

  const text = await res.text();
  if (!res.ok) {
    const parsed = extractApiError(res.status, text);
    return {
      ok: false,
      status: res.status,
      error: parsed.error,
      failureReasons: parsed.failureReasons,
      failedChecks: parsed.failedChecks,
    };
  }

  const data = JSON.parse(text);
  return {
    ok: true,
    status: res.status,
    voiceId: String(data?.data?.voice_id ?? data?.voice_id ?? ""),
    referenceText:
      typeof data?.data?.reference_text === "string"
        ? data.data.reference_text
        : undefined,
  };
}

export async function cloneSpeechWithVoice(params: {
  apiKey: string;
  voiceId: string;
  text: string;
  languageCode: SarvamLanguageCode;
}): Promise<{
  ok: boolean;
  audioBase64?: string;
  mimeType: string;
  latencyMs: number;
  acousticMetrics?: ReturnType<typeof analyzeWavBuffer>;
  error?: string;
}> {
  const start = Date.now();
  const form = new FormData();
  form.append("voice_id", params.voiceId);
  form.append("text", params.text);
  form.append("language_code", params.languageCode);
  form.append("output_audio_codec", "wav");

  const res = await fetch(`${SARVAM_BASE}/voices/clone`, {
    method: "POST",
    headers: { "api-subscription-key": params.apiKey },
    body: form,
  });
  const latencyMs = Date.now() - start;

  if (!res.ok) {
    const txt = await res.text();
    return {
      ok: false,
      mimeType: "audio/wav",
      latencyMs,
      error: extractApiError(res.status, txt).error,
    };
  }

  const data = await res.json();
  const audioBase64 = String(data?.audio_b64 ?? data?.audio ?? "");
  const acousticMetrics = audioBase64
    ? analyzeWavBuffer(Buffer.from(audioBase64, "base64"))
    : null;

  return {
    ok: Boolean(audioBase64),
    audioBase64,
    mimeType: "audio/wav",
    latencyMs,
    acousticMetrics,
    error: audioBase64 ? undefined : "Voice clone endpoint returned empty audio.",
  };
}

export async function detectAudioWatermark(params: {
  apiKey: string;
  audioBuffer: Buffer;
  filename: string;
  mimeType: string;
}): Promise<WatermarkResult> {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(params.audioBuffer)], {
      type: params.mimeType || "audio/wav",
    }),
    params.filename || "clip.wav"
  );

  const res = await fetch(`${SARVAM_BASE}/voices/watermark/detect`, {
    method: "POST",
    headers: { "api-subscription-key": params.apiKey },
    body: form,
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(extractApiError(res.status, txt).error);
  }

  const data = await res.json();
  const payload = data?.data ?? data;
  return {
    verdict: String(payload?.verdict ?? "unknown"),
    analysedSeconds: Number(payload?.analysed_seconds ?? 0),
  };
}

export async function judgeTakeWithPrism(params: {
  apiKey: string;
  state: Record<string, unknown>;
}): Promise<PrismVerdict> {
  const client = createSarvamSdkClient(params.apiKey);
  const response = await client.decisions.create({
    model: "sarvam-prism",
    state: params.state,
    questions: {
      publish_ready: {
        type: "noul",
        instructions:
          "Is this synthesized TTS take accurate, clean, and ready to publish in a production audio drama?",
        criteria: {
          true: "Transcript matches expected spoken words, no tags were read aloud, no severe API warnings or audio artifacts.",
          false: "Contains dropped words, tag read-aloud leaks, severe warnings, clipping, or long abnormal silence.",
        },
      },
      tag_leak_detected: {
        type: "noul",
        instructions:
          "Were any control markup tags (like whisper, happy, laugh, yawn, break, ssml) accidentally spoken aloud in the transcript?",
      },
      failure_category: {
        type: "choice",
        instructions:
          "What is the primary quality or beta issue observed in this take?",
        criteria: {
          none: "No material issue; clean performance",
          dropped_words: "Missing or truncated spoken words relative to script",
          tag_read_aloud: "Control tag name or markup was spoken literally",
          emotion_fade: "Significant energy drop or long silence across a tagged line",
          audio_artifact: "Clipping, near-silence, or abnormal acoustic metrics",
          pronunciation_issue: "Words transcribed differently suggesting mispronunciation",
          api_warning: "API returned warning flags during generation",
        },
      },
      performance_quality: {
        type: "score",
        instructions: "Score overall production readiness of this take.",
        criteria: [
          "unusable",
          "rough",
          "usable",
          "strong",
          "broadcast_ready",
        ],
      },
    },
  });

  const answers = response.answers;
  const publishAns = answers.publish_ready;
  const tagLeakAns = answers.tag_leak_detected;
  const categoryAns = answers.failure_category;
  const qualityAns = answers.performance_quality;

  return {
    publishReadyProb:
      publishAns?.type === "noul" ? Number(publishAns.noul ?? 0) : 0,
    tagLeakProb: tagLeakAns?.type === "noul" ? Number(tagLeakAns.noul ?? 0) : 0,
    failureCategory:
      categoryAns?.type === "choice"
        ? ((categoryAns.choice as PrismVerdict["failureCategory"]) ?? "none")
        : "none",
    failureCategoryConfidence:
      categoryAns?.type === "choice" ? Number(categoryAns.confidence ?? 0) : 0,
    failureCategoryProbs:
      categoryAns?.type === "choice"
        ? ((categoryAns.probabilities as Record<string, number>) ?? {})
        : {},
    performanceScore:
      qualityAns?.type === "score" ? Number(qualityAns.score ?? 0) : 0,
    performanceConfidence:
      qualityAns?.type === "score" ? Number(qualityAns.confidence ?? 0) : 0,
    performanceLegend:
      qualityAns?.type === "score"
        ? ((qualityAns.legend as Record<string, string>) ?? {})
        : {},
    performanceProbs:
      qualityAns?.type === "score"
        ? ((qualityAns.probabilities as Record<string, number>) ?? {})
        : {},
    inputTokens: Number(response.usage?.input_tokens ?? 0),
  };
}

/**
 * Voice Agents Rehearsal Turn:
 * Mirrors Sarvam Voice Agents' real-time model stack:
 *   Saaras v4 (STT) -> sarvam-105b-conversations (Dialogue) -> Bulbul v4 Flash (TTS)
 */
export async function runVoiceAgentTurn(params: {
  apiKey: string;
  flashModelId: string;
  userText?: string;
  audioBuffer?: Buffer;
  filename?: string;
  mimeType?: string;
  persona: string;
  speaker: string;
  languageCode: SarvamLanguageCode;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<VoiceAgentTurnResult> {
  let sttMs = 0;
  let userTranscript = params.userText?.trim() || "";

  if (!userTranscript && params.audioBuffer) {
    const t0 = Date.now();
    const stt = await transcribeWithSaaras({
      apiKey: params.apiKey,
      audioBuffer: params.audioBuffer,
      filename: params.filename || "turn.webm",
      mimeType: params.mimeType || "audio/webm",
      languageCode: params.languageCode,
      mode: "transcribe",
      withWordTimestamps: false,
    });
    sttMs = Date.now() - t0;
    userTranscript = stt.transcript.trim();
  }

  if (!userTranscript) {
    throw new Error("Please speak or type a message for the voice agent.");
  }

  const t1 = Date.now();
  const llmRes = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
    method: "POST",
    headers: {
      "api-subscription-key": params.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "sarvam-105b-conversations",
      max_tokens: 180,
      messages: [
        {
          role: "system",
          content: `You are rehearsing live as a voice agent character. Persona: ${params.persona}. Reply in ${params.languageCode} using native script in 1–2 short, natural spoken sentences with no markdown or XML tags.`,
        },
        ...params.history.slice(-6),
        { role: "user", content: userTranscript },
      ],
    }),
  });
  const llmMs = Date.now() - t1;

  if (!llmRes.ok) {
    const txt = await llmRes.text();
    throw new Error(extractApiError(llmRes.status, txt).error);
  }
  const llmData = await llmRes.json();
  const replyText = String(llmData?.choices?.[0]?.message?.content ?? "").trim();

  const tts = await synthesizeTtsRest({
    apiKey: params.apiKey,
    model: params.flashModelId,
    targetModel: "flash",
    text: replyText.slice(0, 480),
    languageCode: params.languageCode,
    speaker: params.speaker,
    outputAudioCodec: "wav",
    takeIndex: 1,
  });

  return {
    userTranscript,
    replyText,
    audioBase64: tts.audioBase64,
    mimeType: tts.mimeType,
    speaker: params.speaker,
    languageCode: params.languageCode,
    latencies: {
      sttMs,
      llmMs,
      ttsMs: tts.latencyMs,
    },
    error: tts.ok ? undefined : tts.error,
  };
}

/**
 * Cowork / Managed Agents REST integration (`https://chat.sarvamclaw.sarvam.ai`).
 * Uses Authorization: Bearer + X-Panja-Origin: managed_agents (NOT api-subscription-key).
 */
export async function listCoworkAgents(
  apiKey: string
): Promise<CoworkAgentSummary[]> {
  const res = await fetch(`${COWORK_BASE}/v2/agents?limit=20&offset=0`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "X-Panja-Origin": "managed_agents",
      "Content-Type": "application/json",
    },
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(extractApiError(res.status, txt).error);
  }

  const data = await res.json();
  const list: unknown[] = Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data)
    ? data
    : [];

  return list.map((item) => {
    const a = item as Record<string, unknown>;
    return {
      id: String(a.agentId ?? a.id ?? ""),
      name: String(a.name ?? "Unnamed agent"),
      description:
        typeof a.description === "string" ? a.description : undefined,
      status: typeof a.status === "string" ? a.status : undefined,
      raw: a,
    };
  });
}

export async function createCoworkQaAgent(params: {
  apiKey: string;
  name: string;
  mcpUrl?: string;
}): Promise<CoworkAgentSummary> {
  const body: Record<string, unknown> = {
    name: params.name.trim() || "SwarManch Beta QA Agent",
    description:
      "Audits multilingual audio scripts, runs expressive tag linting and chunking, and drafts NDA-safe beta feedback for Sarvam's latest TTS model.",
    instructions:
      "Use the SwarManch MCP tools to lint scripts for the 12 expressive tags, auto-chunk scripts under 500 characters, inspect voice categories, and summarize QA feedback without ever exposing unreleased model IDs or preview URLs.",
  };
  if (params.mcpUrl) {
    body.description = `${body.description} MCP Connector URL: ${params.mcpUrl}`;
  }

  const res = await fetch(`${COWORK_BASE}/v2/agents`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "X-Panja-Origin": "managed_agents",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(extractApiError(res.status, txt).error);
  }

  const data = await res.json();
  return {
    id: String(data?.agentId ?? data?.id ?? "created"),
    name: String(data?.name ?? body.name),
    description:
      typeof data?.description === "string" ? data.description : undefined,
    status: typeof data?.status === "string" ? data.status : "draft",
    raw: data,
  };
}

export async function createPronunciationDictionary(params: {
  apiKey: string;
  pronunciations: Record<string, Record<string, string>>;
}): Promise<{ dictionaryId: string }> {
  const jsonText = JSON.stringify(
    { pronunciations: params.pronunciations },
    null,
    2
  );
  const form = new FormData();
  form.append(
    "file",
    new Blob([jsonText], { type: "application/json" }),
    "dict.json"
  );

  const res = await fetch(
    `${SARVAM_BASE}/text-to-speech/pronunciation-dictionary`,
    {
      method: "POST",
      headers: {
        "api-subscription-key": params.apiKey,
      },
      body: form,
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    const parsed = extractApiError(res.status, errText);
    throw new Error(parsed.error);
  }

  const data = await res.json();
  return { dictionaryId: String(data?.dictionary_id ?? "") };
}

export async function listPronunciationDictionaries(
  apiKey: string
): Promise<{ count: number; dictionaries: string[] }> {
  const res = await fetch(
    `${SARVAM_BASE}/text-to-speech/pronunciation-dictionary`,
    {
      method: "GET",
      headers: {
        "api-subscription-key": apiKey,
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    const parsed = extractApiError(res.status, errText);
    throw new Error(parsed.error);
  }

  const data = await res.json();
  return {
    count: Number(data?.dictionary_count ?? 0),
    dictionaries: Array.isArray(data?.dictionaries)
      ? data.dictionaries.map(String)
      : [],
  };
}

export async function summarizeFeedbackWithSarvam105B(params: {
  apiKey: string;
  telemetrySummary: Record<string, unknown>;
}): Promise<string> {
  const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
    method: "POST",
    headers: {
      "api-subscription-key": params.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "sarvam-105b",
      temperature: 0.3,
      max_tokens: 900,
      reasoning_effort: "none",
      messages: [
        {
          role: "system",
          content:
            "You are a concise QA engineering lead writing a constructive beta feedback summary for Sarvam AI's speech team. Refer to the unreleased model ONLY as \"Sarvam's latest TTS model\" — never invent or print any internal model name or preview URL. Highlight reliability wins, top failure modes, latency insights, and 3 actionable recommendations using bullet points.",
        },
        {
          role: "user",
          content: JSON.stringify(params.telemetrySummary, null, 2),
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    const parsed = extractApiError(res.status, errText);
    throw new Error(parsed.error);
  }

  const data = await res.json();
  return String(data?.choices?.[0]?.message?.content ?? "").trim();
}
