import { NextResponse } from "next/server";
import { createCoworkQaAgent, listCoworkAgents } from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";

export const maxDuration = 60;

export async function GET(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "cowork-agents");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  try {
    const agents = await listCoworkAgents(config.apiKey);
    return NextResponse.json({ agents });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to query Sarvam Cowork / Managed Agents API.",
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
  const guard = guardServerApiAccess(req, config, "cowork-agents");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const name =
    typeof body.name === "string" && body.name.trim()
      ? body.name.trim()
      : "SwarManch Beta QA Agent";
  const mcpUrl =
    typeof body.mcpUrl === "string" && body.mcpUrl.trim()
      ? body.mcpUrl.trim()
      : undefined;

  try {
    const agent = await createCoworkQaAgent({
      apiKey: config.apiKey,
      name,
      mcpUrl,
    });
    return NextResponse.json({ agent });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to create Cowork agent.",
      },
      { status: 502 }
    );
  }
}
