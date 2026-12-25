import { NextResponse } from "next/server";
import { cloneSpeechWithVoice } from "@/lib/sarvam/client";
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
  const guard = guardServerApiAccess(req, config, "content-studio-clone");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const voiceId = typeof body.voiceId === "string" ? body.voiceId.trim() : "";
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const languageCode =
    typeof body.languageCode === "string" && isValidLanguageCode(body.languageCode)
      ? body.languageCode
      : "hi-IN";

  if (!voiceId || !text) {
    return NextResponse.json(
      { error: "Both voiceId and text are required." },
      { status: 400 }
    );
  }

  try {
    const res = await cloneSpeechWithVoice({
      apiKey: config.apiKey,
      voiceId,
      text,
      languageCode,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 502 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Voice clone synthesis failed.",
      },
      { status: 502 }
    );
  }
}
