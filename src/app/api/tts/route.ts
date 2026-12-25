import { NextResponse } from "next/server";
import {
  synthesizeTtsRest,
  synthesizeTtsStream,
} from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";
import { isValidLanguageCode } from "@/lib/sarvam/languages";
import type { TakeResult } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      {
        error:
          "Missing SARVAM_API_KEY. Set it in .env.local or enter it in Settings (session-only).",
      },
      { status: 401 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const text = typeof body.text === "string" ? body.text : "";
  const languageCode =
    typeof body.languageCode === "string" ? body.languageCode : "en-IN";
  const speaker =
    typeof body.speaker === "string" && body.speaker.trim()
      ? body.speaker.trim()
      : "aparna_en_companion";
  const targetModel: "beta" | "flash" =
    body.targetModel === "flash" ? "flash" : "beta";
  const transport: "rest" | "stream" =
    body.transport === "stream" ? "stream" : "rest";
  const takes = Math.max(1, Math.min(3, Number(body.takes ?? 1) || 1));

  if (!text.trim()) {
    return NextResponse.json(
      { error: "Script text cannot be empty." },
      { status: 400 }
    );
  }
  if (!isValidLanguageCode(languageCode)) {
    return NextResponse.json(
      { error: `Unsupported language code: ${languageCode}` },
      { status: 400 }
    );
  }

  const modelId =
    targetModel === "beta" ? config.betaModelId : config.flashModelId;

  if (targetModel === "beta" && !modelId) {
    return NextResponse.json(
      {
        error:
          "SARVAM_BETA_TTS_MODEL is not configured. Set it in .env.local or enter your early-access model ID in Settings (kept session-only).",
      },
      { status: 400 }
    );
  }

  const pace =
    typeof body.pace === "number" && body.pace >= 0.5 && body.pace <= 2.0
      ? body.pace
      : undefined;
  const pitch =
    typeof body.pitch === "number" && body.pitch >= -0.5 && body.pitch <= 0.5
      ? body.pitch
      : undefined;
  const loudness =
    typeof body.loudness === "number" &&
    body.loudness >= 0.1 &&
    body.loudness <= 2.5
      ? body.loudness
      : undefined;
  const speechSampleRate =
    typeof body.speechSampleRate === "number"
      ? body.speechSampleRate
      : undefined;
  const outputAudioCodec =
    typeof body.outputAudioCodec === "string" && body.outputAudioCodec.trim()
      ? body.outputAudioCodec.trim()
      : transport === "stream"
      ? "mp3"
      : "wav";
  const dictId =
    typeof body.dictId === "string" && body.dictId.trim()
      ? body.dictId.trim()
      : undefined;

  const guard = guardServerApiAccess(req, config, "tts", {
    textLength: text.trim().length,
    takes,
    transport,
    hasDictId: Boolean(dictId),
  });
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  const fn = transport === "stream" ? synthesizeTtsStream : synthesizeTtsRest;

  // Execute multi-takes sequentially to avoid unnecessary 429 rate limits on beta access
  const results: TakeResult[] = [];
  for (let i = 1; i <= takes; i++) {
    const res = await fn({
      apiKey: config.apiKey,
      model: modelId,
      targetModel,
      text,
      languageCode,
      speaker,
      pace,
      pitch,
      loudness,
      speechSampleRate,
      outputAudioCodec,
      dictId,
      takeIndex: i,
    });
    results.push(res);
  }

  const response = NextResponse.json({ takes: results });
  if (guard.setCookieHeader) {
    response.headers.set("Set-Cookie", guard.setCookieHeader);
  }
  if (typeof guard.remaining === "number") {
    response.headers.set(
      "X-SwarManch-Demo-Remaining",
      String(guard.remaining)
    );
  }
  return response;
}
