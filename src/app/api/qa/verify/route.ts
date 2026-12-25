import { NextResponse } from "next/server";
import { computeWordErrorRate, detectTagLeaks } from "@/lib/qa/metrics";
import {
  computeSemanticSimilarityWithEmbeddingGemma,
  judgeTakeWithPrism,
  transcribeWithSaaras,
} from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";
import { isValidLanguageCode } from "@/lib/sarvam/languages";
import type { QaReport } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "qa-verify");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const expectedText =
    typeof body.expectedText === "string" ? body.expectedText : "";
  const audioBase64 =
    typeof body.audioBase64 === "string" ? body.audioBase64 : "";
  const mimeType =
    typeof body.mimeType === "string" && body.mimeType
      ? body.mimeType
      : "audio/wav";
  const languageCode =
    typeof body.languageCode === "string" && isValidLanguageCode(body.languageCode)
      ? body.languageCode
      : "unknown";
  const warnings = Array.isArray(body.warnings)
    ? body.warnings.map(String)
    : [];
  const latencyMs = typeof body.latencyMs === "number" ? body.latencyMs : null;
  const acousticMetrics = body.acousticMetrics ?? null;

  if (!audioBase64) {
    return NextResponse.json(
      { error: "audioBase64 is required for QA verification." },
      { status: 400 }
    );
  }

  const ext = mimeType.includes("mpeg")
    ? "mp3"
    : mimeType.includes("ogg")
    ? "ogg"
    : mimeType.includes("flac")
    ? "flac"
    : "wav";

  try {
    const stt = await transcribeWithSaaras({
      apiKey: config.apiKey,
      audioBuffer: Buffer.from(audioBase64, "base64"),
      filename: `take.${ext}`,
      mimeType,
      languageCode,
      mode: "verbatim",
      withWordTimestamps: true,
    });

    const werRes = computeWordErrorRate(expectedText, stt.transcript);
    const tagLeaks = detectTagLeaks(expectedText, stt.transcript);

    // Run EmbeddingGemma 2 (Token Factory) and Sarvam Prism in parallel
    let semanticSimilarity: number | null = null;
    let embeddingError: string | undefined;
    let prism = null;
    let prismError: string | undefined;

    await Promise.all([
      computeSemanticSimilarityWithEmbeddingGemma({
        apiKey: config.apiKey,
        reference: expectedText,
        hypothesis: stt.transcript,
      })
        .then((score) => {
          semanticSimilarity = score;
        })
        .catch((eErr) => {
          embeddingError =
            eErr instanceof Error
              ? eErr.message
              : "EmbeddingGemma 2 similarity failed.";
        }),
      judgeTakeWithPrism({
        apiKey: config.apiKey,
        state: {
          expected_script_with_tags: expectedText,
          saaras_verbatim_transcript: stt.transcript,
          word_error_rate: werRes.wer,
          matched_word_ratio: werRes.matchedWordRatio,
          missing_words: werRes.missingWords,
          detected_tag_leaks: tagLeaks,
          api_warnings: warnings,
          latency_ms: latencyMs,
          acoustic_metrics: acousticMetrics,
          language_code: languageCode,
        },
      })
        .then((verdict) => {
          prism = verdict;
        })
        .catch((pErr) => {
          prismError =
            pErr instanceof Error ? pErr.message : "Sarvam Prism scoring failed.";
        }),
    ]);

    const report: QaReport = {
      transcript: stt.transcript,
      detectedLanguage: stt.languageCode,
      sttRequestId: stt.requestId,
      words: stt.words,
      wer: werRes.wer,
      matchedWordRatio: werRes.matchedWordRatio,
      missingWords: werRes.missingWords,
      tagLeaks,
      semanticSimilarity,
      embeddingError,
      prism,
      prismError,
    };

    return NextResponse.json(report);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Saaras v4 QA verification failed.",
      },
      { status: 502 }
    );
  }
}
