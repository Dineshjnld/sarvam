import { NextResponse } from "next/server";
import { detectAudioWatermark } from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";

export const maxDuration = 60;

export async function POST(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "content-studio-watermark");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const audioBase64 =
    typeof body.audioBase64 === "string" ? body.audioBase64 : "";
  const mimeType =
    typeof body.mimeType === "string" && body.mimeType
      ? body.mimeType
      : "audio/wav";
  if (!audioBase64) {
    return NextResponse.json(
      { error: "audioBase64 is required for watermark detection." },
      { status: 400 }
    );
  }

  const ext = mimeType.includes("mpeg") ? "mp3" : "wav";
  try {
    const res = await detectAudioWatermark({
      apiKey: config.apiKey,
      audioBuffer: Buffer.from(audioBase64, "base64"),
      filename: `audit.${ext}`,
      mimeType,
    });
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Watermark detection failed.",
      },
      { status: 502 }
    );
  }
}
