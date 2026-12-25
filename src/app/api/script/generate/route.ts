import { NextResponse } from "next/server";
import { generateSceneWithSarvam105B } from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";
import {
  isValidLanguageCode,
  LANGUAGE_BY_CODE,
} from "@/lib/sarvam/languages";
import { VOICE_CATALOG } from "@/lib/sarvam/voices";

export const maxDuration = 60;

export async function POST(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "script-generate");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const model =
    typeof body.model === "string" && body.model.trim()
      ? body.model.trim()
      : "sarvam-105b";
  const languageCode =
    typeof body.languageCode === "string" && isValidLanguageCode(body.languageCode)
      ? body.languageCode
      : "hi-IN";
  const genre =
    typeof body.genre === "string" && body.genre.trim()
      ? body.genre.trim()
      : "Horror & Suspense";
  const beatCount = Math.max(1, Math.min(5, Number(body.beatCount ?? 3) || 3));

  if (!prompt) {
    return NextResponse.json(
      { error: "Please enter a scene brief for the director model." },
      { status: 400 }
    );
  }

  const langSpec = LANGUAGE_BY_CODE[languageCode];
  const genreVoices = VOICE_CATALOG.filter((v) => v.category === genre).map(
    (v) => v.id
  );
  const localeVoices = VOICE_CATALOG.filter((v) =>
    v.localeHint.includes(languageCode)
  ).map((v) => v.id);
  const allowedSpeakers = Array.from(
    new Set([
      langSpec.defaultSpeaker,
      ...genreVoices.slice(0, 4),
      ...localeVoices.slice(0, 4),
      "aparna_en_companion",
      "simran_hi_latenight",
    ])
  );

  try {
    const result = await generateSceneWithSarvam105B({
      apiKey: config.apiKey,
      prompt,
      languageCode,
      genre,
      beatCount,
      allowedSpeakers,
      model,
    });
    return NextResponse.json({
      beats: result.beats.map((b, idx) => ({
        id: `gen-${Date.now()}-${idx}`,
        character: b.character,
        speaker: b.speaker,
        languageCode,
        text: b.text,
        pauseAfterMs: b.pauseAfterMs,
        directionNote: b.directionNote,
      })),
      requestId: result.requestId,
      modelUsed: result.modelUsed,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Sarvam 105B failed to generate the scene.",
      },
      { status: 502 }
    );
  }
}
