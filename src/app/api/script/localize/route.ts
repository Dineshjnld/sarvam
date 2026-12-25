import { NextResponse } from "next/server";
import { localizeBeatWithMayura } from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";
import {
  isValidLanguageCode,
  LANGUAGE_BY_CODE,
  type SarvamLanguageCode,
} from "@/lib/sarvam/languages";

export const maxDuration = 60;

export async function POST(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "script-localize");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const targetLanguageCode =
    typeof body.targetLanguageCode === "string" &&
    isValidLanguageCode(body.targetLanguageCode)
      ? body.targetLanguageCode
      : null;
  if (!targetLanguageCode) {
    return NextResponse.json(
      { error: "Valid targetLanguageCode is required." },
      { status: 400 }
    );
  }

  const rawBeats = Array.isArray(body.beats) ? body.beats : [];
  if (rawBeats.length === 0) {
    return NextResponse.json(
      { error: "No beats provided to localize." },
      { status: 400 }
    );
  }

  const validModes = [
    "formal",
    "modern-colloquial",
    "classic-colloquial",
    "code-mixed",
  ] as const;
  const mode = validModes.includes(
    body.mode as (typeof validModes)[number]
  )
    ? (body.mode as (typeof validModes)[number])
    : "modern-colloquial";

  const model =
    body.model === "sarvam-translate:v1" ? "sarvam-translate:v1" : "mayura:v1";
  const defaultSpeaker = LANGUAGE_BY_CODE[targetLanguageCode].defaultSpeaker;

  try {
    const localized = [];
    for (const item of rawBeats) {
      const b = item as Record<string, unknown>;
      const text = typeof b.text === "string" ? b.text : "";
      const sourceLang: SarvamLanguageCode | "auto" =
        typeof b.languageCode === "string" && isValidLanguageCode(b.languageCode)
          ? b.languageCode
          : "auto";
      if (!text.trim()) continue;
      if (sourceLang === targetLanguageCode) {
        localized.push({
          id: String(b.id ?? ""),
          text,
          languageCode: targetLanguageCode,
          speaker:
            typeof b.speaker === "string" && b.speaker
              ? b.speaker
              : defaultSpeaker,
        });
        continue;
      }

      const res = await localizeBeatWithMayura({
        apiKey: config.apiKey,
        text,
        sourceLanguageCode: sourceLang,
        targetLanguageCode,
        model,
        mode,
      });

      localized.push({
        id: String(b.id ?? ""),
        text: res.translatedText,
        languageCode: targetLanguageCode,
        speaker: defaultSpeaker,
        requestId: res.requestId,
        modelUsed: res.modelUsed,
      });
    }

    return NextResponse.json({
      beats: localized,
      targetLanguageCode,
      crossLingualFallback:
        LANGUAGE_BY_CODE[targetLanguageCode].crossLingualFallback,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Mayura translation failed.",
      },
      { status: 502 }
    );
  }
}
