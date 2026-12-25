import { NextResponse } from "next/server";
import {
  createPronunciationDictionary,
  listPronunciationDictionaries,
} from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";

export async function GET(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "pronunciation");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  try {
    const res = await listPronunciationDictionaries(config.apiKey);
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to list pronunciation dictionaries.",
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
  const guard = guardServerApiAccess(req, config, "pronunciation");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const pronunciations = body.pronunciations;
  if (
    !pronunciations ||
    typeof pronunciations !== "object" ||
    Array.isArray(pronunciations)
  ) {
    return NextResponse.json(
      {
        error:
          'Body must contain a "pronunciations" object keyed by language code (e.g. {"hi-IN": {"B2B": "B to B"}}).',
      },
      { status: 400 }
    );
  }

  try {
    const res = await createPronunciationDictionary({
      apiKey: config.apiKey,
      pronunciations: pronunciations as Record<string, Record<string, string>>,
    });
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to create pronunciation dictionary.",
      },
      { status: 502 }
    );
  }
}
