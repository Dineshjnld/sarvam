import { NextResponse } from "next/server";
import { dictateAudio } from "@/lib/sarvam/client";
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
  const guard = guardServerApiAccess(req, config, "dictate");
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
  const rawLang = String(form.get("languageCode") ?? "auto");
  const languageCode = isValidLanguageCode(rawLang) ? rawLang : "auto";
  const rawMode = String(form.get("mode") ?? "codemix");
  const mode =
    rawMode === "transcribe" || rawMode === "translit" ? rawMode : "codemix";
  const rawPreset = String(form.get("stylePreset") ?? "clean");
  const stylePreset =
    rawPreset === "formal" || rawPreset === "casual" || rawPreset === "message"
      ? rawPreset
      : "clean";
  const styleRules = String(form.get("styleRules") ?? "").trim();
  const rawVocab = String(form.get("vocabulary") ?? "").trim();

  let vocabulary: Array<{ word: string; sounds_like?: string[]; description?: string }> = [];
  if (rawVocab) {
    vocabulary = rawVocab
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30)
      .map((word) => ({ word }));
  }

  try {
    const buffer = Buffer.from(await blob.arrayBuffer());
    const result = await dictateAudio({
      apiKey: config.apiKey,
      audioBuffer: buffer,
      filename: blob.name || "dictation.webm",
      mimeType: blob.type || "audio/webm",
      languageCode,
      mode,
      stylePreset,
      styleRules: styleRules || undefined,
      vocabulary: vocabulary.length > 0 ? vocabulary : undefined,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Sarvam Dictate call failed.",
      },
      { status: 502 }
    );
  }
}
