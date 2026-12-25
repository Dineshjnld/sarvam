import { NextResponse } from "next/server";
import { runVoiceAgentTurn } from "@/lib/sarvam/client";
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
  const guard = guardServerApiAccess(req, config, "voice-agent");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  const contentType = req.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      const userText = String(form.get("userText") ?? "");
      const persona = String(
        form.get("persona") ?? "Friendly Indian audio drama director"
      );
      const speaker = String(form.get("speaker") ?? "ritu_hi_conversation");
      const rawLang = String(form.get("languageCode") ?? "hi-IN");
      const languageCode = isValidLanguageCode(rawLang) ? rawLang : "hi-IN";
      let history: Array<{ role: "user" | "assistant"; content: string }> = [];
      try {
        history = JSON.parse(String(form.get("history") ?? "[]"));
      } catch {
        history = [];
      }

      let audioBuffer: Buffer | undefined;
      let filename: string | undefined;
      let mimeType: string | undefined;
      if (file && typeof (file as Blob).arrayBuffer === "function") {
        const blob = file as File;
        audioBuffer = Buffer.from(await blob.arrayBuffer());
        filename = blob.name || "turn.webm";
        mimeType = blob.type || "audio/webm";
      }

      const result = await runVoiceAgentTurn({
        apiKey: config.apiKey,
        flashModelId: config.flashModelId,
        userText,
        audioBuffer,
        filename,
        mimeType,
        persona,
        speaker,
        languageCode,
        history,
      });
      return NextResponse.json(result);
    }

    const body = (await req.json()) as Record<string, unknown>;
    const rawLang = String(body.languageCode ?? "hi-IN");
    const languageCode = isValidLanguageCode(rawLang) ? rawLang : "hi-IN";
    const result = await runVoiceAgentTurn({
      apiKey: config.apiKey,
      flashModelId: config.flashModelId,
      userText: typeof body.userText === "string" ? body.userText : "",
      persona:
        typeof body.persona === "string" && body.persona.trim()
          ? body.persona.trim()
          : "Friendly Indian audio drama director",
      speaker:
        typeof body.speaker === "string" && body.speaker.trim()
          ? body.speaker.trim()
          : "ritu_hi_conversation",
      languageCode,
      history: Array.isArray(body.history)
        ? (body.history as Array<{ role: "user" | "assistant"; content: string }>)
        : [],
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Voice agent turn failed.",
      },
      { status: 502 }
    );
  }
}
