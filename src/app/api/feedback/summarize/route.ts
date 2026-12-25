import { NextResponse } from "next/server";
import { summarizeFeedbackWithSarvam105B } from "@/lib/sarvam/client";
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
  const guard = guardServerApiAccess(req, config, "feedback-summarize");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const telemetrySummary =
    body.telemetrySummary && typeof body.telemetrySummary === "object"
      ? (body.telemetrySummary as Record<string, unknown>)
      : null;

  if (!telemetrySummary) {
    return NextResponse.json(
      { error: "telemetrySummary object is required." },
      { status: 400 }
    );
  }

  try {
    const summary = await summarizeFeedbackWithSarvam105B({
      apiKey: config.apiKey,
      telemetrySummary,
    });
    return NextResponse.json({ summary });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Sarvam 105B failed to summarize feedback.",
      },
      { status: 502 }
    );
  }
}
