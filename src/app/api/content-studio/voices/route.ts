import { NextResponse } from "next/server";
import { createClonedVoice, listClonedVoices } from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";
import { isValidLanguageCode } from "@/lib/sarvam/languages";

export const maxDuration = 60;

export async function GET(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "content-studio-voices");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  try {
    const voices = await listClonedVoices(config.apiKey);
    return NextResponse.json({ voices });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to list cloned voices.",
      },
      { status: 502 }
    );
  }
}

export async function POST(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "content-studio-voices");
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
      { error: "Reference audio file field 'file' is required (5–60s clip)." },
      { status: 400 }
    );
  }

  const blob = file as File;
  const name = String(form.get("name") ?? "swarmanch-voice").trim();
  const rawLang = String(form.get("languageCode") ?? "en-IN");
  const languageCode = isValidLanguageCode(rawLang) ? rawLang : "en-IN";

  try {
    const buffer = Buffer.from(await blob.arrayBuffer());
    const result = await createClonedVoice({
      apiKey: config.apiKey,
      fileBuffer: buffer,
      filename: blob.name || "reference.wav",
      mimeType: blob.type || "audio/wav",
      name,
      languageCode,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : result.status || 422 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Instant voice creation failed.",
      },
      { status: 502 }
    );
  }
}
