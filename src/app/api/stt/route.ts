import { NextResponse } from "next/server";
import { transcribeWithSaaras } from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";
import { isValidLanguageCode } from "@/lib/sarvam/languages";

export const maxDuration = 60;

export async function POST(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "stt");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data upload." },
      { status: 400 }
    );
  }

  const file = form.get("file");
  if (!file || typeof (file as Blob).arrayBuffer !== "function") {
    return NextResponse.json(
      { error: "Audio file field 'file' is required." },
      { status: 400 }
    );
  }

  const blob = file as File;
  const rawLang = String(form.get("languageCode") ?? "unknown");
  const languageCode = isValidLanguageCode(rawLang) ? rawLang : "unknown";
  const rawMode = String(form.get("mode") ?? "transcribe");
  const allowedModes = ["transcribe", "codemix", "verbatim", "translit", "translate"] as const;
  const mode = allowedModes.includes(rawMode as (typeof allowedModes)[number])
    ? (rawMode as (typeof allowedModes)[number])
    : "transcribe";

  try {
    const buffer = Buffer.from(await blob.arrayBuffer());
    const result = await transcribeWithSaaras({
      apiKey: config.apiKey,
      audioBuffer: buffer,
      filename: blob.name || "prompt.webm",
      mimeType: blob.type || "audio/webm",
      languageCode,
      mode,
      withWordTimestamps: false,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Saaras v4 transcription failed.",
      },
      { status: 502 }
    );
  }
}
